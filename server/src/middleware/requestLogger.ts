// Request logging: one structured JSON line per request, written when the
// response finishes.
//
// Deliberately logged: time, request id, method, route path, status, duration,
// and the signed-in user's id. Deliberately NOT logged: request bodies (they
// contain passwords), cookies and Authorization headers (they contain tokens),
// and query strings.
import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

declare module 'express-serve-static-core' {
  interface Request {
    id: string
    userId?: string
  }
}

export type LogLine = Record<string, unknown>
export type Logger = (line: LogLine) => void

export const consoleLogger: Logger = (line) => {
  const out = JSON.stringify(line)
  if (line.level === 'error') console.error(out)
  else console.log(out)
}

export function requestLogger(log: Logger) {
  return (req: Request, res: Response, next: NextFunction) => {
    req.id = randomUUID()
    res.setHeader('X-Request-Id', req.id)
    const started = process.hrtime.bigint()
    res.on('finish', () => {
      log({
        level: res.statusCode >= 500 ? 'error' : 'info',
        time: new Date().toISOString(),
        requestId: req.id,
        method: req.method,
        // originalUrl, not req.path: inside a mounted router Express strips the
        // mount prefix, so req.path would read "/" for POST /api/outfits.
        // Path only — never the query string.
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
        userId: req.userId ?? null,
      })
    })
    next()
  }
}
