// Authentication endpoints: register, login, logout, current user.
import bcrypt from 'bcryptjs'
import { Router, type RequestHandler } from 'express'
import type pg from 'pg'
import { z } from 'zod'
import type { Config } from '../config.ts'
import { PG_UNIQUE_VIOLATION, pgCode } from '../db.ts'
import { conflict, unauthorized } from '../errors.ts'
import type { AuthTools } from '../middleware/auth.ts'
import { text } from '../validation.ts'

const email = z
  .string({ error: 'E-mail is required.' })
  .trim()
  .toLowerCase()
  .max(254, 'E-mail is too long.')
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter a valid e-mail address.')

const registerBody = z.object({
  name: text('Name', 1, 80),
  email,
  password: z
    .string({ error: 'Password is required.' })
    .min(8, 'Password must be at least 8 characters.')
    // bcrypt only reads the first 72 BYTES; refuse longer input rather than silently truncating it
    .refine((p) => Buffer.byteLength(p, 'utf8') <= 72, 'Password must be at most 72 bytes.'),
}).strict()
const loginBody = z.object({ email, password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(200) }).strict()

type UserRow = { id: string; email: string; name: string; password_hash: string; token_version: number; created_at: Date }
const publicUser = (u: UserRow) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.created_at })

export function authRoutes(cfg: Config, pool: pg.Pool, auth: AuthTools, guessLimit: RequestHandler) {
  const r = Router()
  // Compared against when the e-mail is unknown, so "no such user" and "wrong
  // password" take the same time and return the same answer.
  const dummyHash = bcrypt.hashSync('not-a-real-password', cfg.BCRYPT_ROUNDS)

  r.post('/register', guessLimit, async (req, res) => {
    const body = registerBody.parse(req.body)
    const hash = await bcrypt.hash(body.password, cfg.BCRYPT_ROUNDS)
    try {
      const { rows } = await pool.query<UserRow>(
        'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING *',
        [body.email, body.name, hash],
      )
      auth.issue(res, rows[0])
      res.status(201).json({ user: publicUser(rows[0]) })
    } catch (err) {
      if (pgCode(err) === PG_UNIQUE_VIOLATION) throw conflict('An account with this e-mail already exists.', { email: 'Already registered.' })
      throw err
    }
  })

  r.post('/login', guessLimit, async (req, res) => {
    const body = loginBody.parse(req.body)
    const { rows } = await pool.query<UserRow>('SELECT * FROM users WHERE email = $1', [body.email])
    const user = rows[0]
    const ok = await bcrypt.compare(body.password, user?.password_hash ?? dummyHash)
    // One message for both cases: never reveal whether the e-mail exists.
    if (!user || !ok) throw unauthorized('Incorrect e-mail or password.')
    auth.issue(res, user)
    res.json({ user: publicUser(user) })
  })

  r.post('/logout', auth.requireAuth, async (req, res) => {
    // Revoke every token issued so far for this user, then drop the cookie.
    await pool.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.userId])
    auth.clear(res)
    res.status(204).end()
  })

  // "Who am I?" — asked by the frontend on every page load. Being signed out is
  // a normal answer, not an error: 200 with `user: null` (a 401 here would fill
  // every visitor's browser console with failed requests).
  r.get('/me', async (req, res) => {
    const userId = await auth.identify(req)
    if (!userId) {
      res.json({ user: null })
      return
    }
    req.userId = userId
    const { rows } = await pool.query<UserRow>('SELECT * FROM users WHERE id = $1', [userId])
    res.json({ user: rows[0] ? publicUser(rows[0]) : null })
  })

  return r
}
