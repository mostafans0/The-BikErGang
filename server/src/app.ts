// The Express application: middleware order matters and is deliberate.
//
//   request logger → security headers → CORS (one origin) → JSON body parser
//   → cookie parser → routes → 404 → central error handler
import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import rateLimit from 'express-rate-limit'
import helmet from 'helmet'
import type pg from 'pg'
import type { Config } from './config.ts'
import { forbidden } from './errors.ts'
import { createAuth } from './middleware/auth.ts'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.ts'
import { consoleLogger, requestLogger, type Logger } from './middleware/requestLogger.ts'
import { authRoutes } from './routes/auth.ts'
import { cartRoutes } from './routes/cart.ts'
import { motorcycleRoutes } from './routes/motorcycles.ts'
import { outfitRoutes } from './routes/outfits.ts'

export function createApp(cfg: Config, pool: pg.Pool, log: Logger = consoleLogger) {
  const app = express()
  app.disable('x-powered-by')
  // Responses carry account data: never let a browser or proxy store them, and
  // do not offer ETags (which invite conditional requests and 304s from cache).
  app.disable('etag')

  app.use(requestLogger(log))
  app.use(helmet())
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })
  // Only the configured frontend origin may call the API from a browser, and
  // only it may send the session cookie.
  app.use(cors({ origin: cfg.FRONTEND_ORIGIN, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'] }))
  // CSRF: a browser always sends an Origin header on cross-origin and on
  // state-changing requests. Refuse any request that would change data and
  // comes from a different origin than the frontend. (CORS alone only stops a
  // page READING the response — the request itself would still run.) Requests
  // with no Origin are non-browser clients (curl, tests, the API collection),
  // which carry no ambient cookies to abuse.
  app.use((req, _res, next) => {
    const origin = req.get('origin')
    const changesData = !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
    if (changesData && origin && origin !== cfg.FRONTEND_ORIGIN) return next(forbidden('Requests from this origin are not allowed.'))
    next()
  })
  // Bodies must be JSON and small.
  app.use(express.json({ limit: '32kb' }))
  app.use(cookieParser())

  const auth = createAuth(cfg, pool)

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1')
    res.json({ status: 'ok' })
  })

  // Slow down password guessing: 20 sign-in / sign-up attempts per 15 minutes
  // per client. Applied ONLY to login and register — not to /me (which the
  // frontend calls on every page load) or logout.
  const authLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => cfg.NODE_ENV === 'test',
    handler: (req, res) => {
      res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Please wait a few minutes and try again.' }, requestId: req.id })
    },
  })

  app.use('/api/auth', authRoutes(cfg, pool, auth, authLimiter))
  app.use('/api/motorcycles', motorcycleRoutes(pool, auth))
  app.use('/api/outfits', outfitRoutes(pool, auth))
  app.use('/api/cart', cartRoutes(pool, auth))

  app.use(notFoundHandler)
  app.use(errorHandler(log))
  return app
}
