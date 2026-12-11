// Authentication: a signed JWT in an httpOnly cookie.
//
//  * Login/register issue a JWT { sub: userId, tv: tokenVersion } that expires
//    after JWT_EXPIRES_MINUTES. It is set as an httpOnly, SameSite=Lax cookie
//    (Secure in production), so page JavaScript can never read it.
//  * requireAuth verifies the signature + expiry AND checks the token's `tv`
//    against the user's current token_version in the database.
//  * Logout bumps token_version, which REVOKES every token issued before it —
//    a stolen or copied cookie stops working immediately, not at expiry — and
//    clears the cookie.
import type { CookieOptions, NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import type pg from 'pg'
import type { Config } from '../config.ts'
import { unauthorized } from '../errors.ts'
import { isUuid } from '../validation.ts'

export const COOKIE_NAME = 'bg_session'

export type AuthTools = {
  issue: (res: Response, user: { id: string; token_version: number }) => void
  clear: (res: Response) => void
  requireAuth: (req: Request, res: Response, next: NextFunction) => Promise<void>
  /** The signed-in user's id, or null — for endpoints that answer either way. */
  identify: (req: Request) => Promise<string | null>
}

export function createAuth(cfg: Config, pool: pg.Pool): AuthTools {
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: cfg.NODE_ENV === 'production',
    path: '/',
  }
  const maxAgeMs = cfg.JWT_EXPIRES_MINUTES * 60_000

  // Verify the cookie's token and return the user id, or throw a 401.
  const verify = async (req: Request): Promise<string> => {
    const token = (req.cookies as Record<string, string> | undefined)?.[COOKIE_NAME]
    if (!token) throw unauthorized()
    let payload: jwt.JwtPayload
    try {
      // Pin the algorithm: never accept `none` or a different family.
      payload = jwt.verify(token, cfg.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload
    } catch {
      throw unauthorized('Your session has expired. Please sign in again.')
    }
    if (!isUuid(payload.sub)) throw unauthorized()
    const { rows } = await pool.query<{ token_version: number }>('SELECT token_version FROM users WHERE id = $1', [payload.sub])
    // Unknown user (deleted) or a token from before the last logout.
    if (!rows[0] || rows[0].token_version !== payload.tv) throw unauthorized('Your session has ended. Please sign in again.')
    return payload.sub
  }

  return {
    issue(res, user) {
      const token = jwt.sign({ tv: user.token_version }, cfg.JWT_SECRET, {
        subject: user.id,
        expiresIn: cfg.JWT_EXPIRES_MINUTES * 60,
        algorithm: 'HS256',
      })
      res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: maxAgeMs })
    },

    clear(res) {
      res.clearCookie(COOKIE_NAME, cookieOptions)
    },

    async requireAuth(req, _res, next) {
      try {
        req.userId = await verify(req)
        next()
      } catch (err) {
        next(err)
      }
    },

    async identify(req) {
      try {
        return await verify(req)
      } catch {
        return null
      }
    },
  }
}
