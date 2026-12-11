// Garage — a rider's motorcycles. Full CRUD, every query scoped to the
// signed-in user (`AND user_id = $n`), so one rider can never read, change or
// delete another rider's bike: to them it simply does not exist (404).
import { Router } from 'express'
import type pg from 'pg'
import { z } from 'zod'
import { PG_UNIQUE_VIOLATION, pgCode, pgConstraint } from '../db.ts'
import { badRequest, conflict, notFound } from '../errors.ts'
import type { AuthTools } from '../middleware/auth.ts'
import { idParam, text } from '../validation.ts'

const CATEGORIES = ['Naked', 'Sport', 'Touring', 'Adventure', 'Cruiser', 'Scooter'] as const
const maxYear = () => new Date().getFullYear() + 1

const fields = {
  year: z.number({ error: 'Year must be a number.' }).int('Year must be a whole number.').min(1950, 'Year must be 1950 or later.')
    .refine((y) => y <= maxYear(), { error: 'Year cannot be in the future.' }),
  make: text('Manufacturer', 2, 40),
  model: text('Model', 1, 60),
  category: z.enum(CATEGORIES, { error: `Category must be one of: ${CATEGORIES.join(', ')}.` }),
  engineCc: z.number({ error: 'Engine size must be a number (cc).' }).int().min(50, 'Engine must be at least 50 cc.').max(3000, 'Engine must be at most 3000 cc.').nullable(),
  isActive: z.boolean({ error: 'isActive must be true or false.' }),
}
const createBody = z.object({ ...fields, engineCc: fields.engineCc.optional(), isActive: fields.isActive.optional() }).strict()
const updateBody = z.object(fields).partial().strict()

type Row = { id: string; year: number; make: string; model: string; category: string; engine_cc: number | null; is_active: boolean; created_at: Date; updated_at: Date }
const present = (m: Row) => ({
  id: m.id, year: m.year, make: m.make, model: m.model, category: m.category,
  engineCc: m.engine_cc, isActive: m.is_active, createdAt: m.created_at, updatedAt: m.updated_at,
})
const COLUMNS = 'id, year, make, model, category, engine_cc, is_active, created_at, updated_at'

function translate(err: unknown): never {
  if (pgCode(err) === PG_UNIQUE_VIOLATION && pgConstraint(err) === 'motorcycles_no_duplicates') {
    throw conflict('This motorcycle is already in your garage.', { model: 'Already in your garage.' })
  }
  // Two requests changed the active bike at the same moment; the database's
  // one-active-bike rule let exactly one of them through.
  if (pgCode(err) === PG_UNIQUE_VIOLATION && pgConstraint(err) === 'motorcycles_one_active') {
    throw conflict('Your garage was changed at the same time. Please try again.')
  }
  throw err
}

export function motorcycleRoutes(pool: pg.Pool, auth: AuthTools) {
  const r = Router()
  r.use(auth.requireAuth)

  // READ — the signed-in rider's garage.
  r.get('/', async (req, res) => {
    const { rows } = await pool.query<Row>(`SELECT ${COLUMNS} FROM motorcycles WHERE user_id = $1 ORDER BY created_at, id`, [req.userId])
    res.json({ motorcycles: rows.map(present) })
  })

  r.get('/:id', async (req, res) => {
    const { rows } = await pool.query<Row>(`SELECT ${COLUMNS} FROM motorcycles WHERE id = $1 AND user_id = $2`, [idParam(req.params.id, 'Motorcycle'), req.userId])
    if (!rows[0]) throw notFound('Motorcycle')
    res.json({ motorcycle: present(rows[0]) })
  })

  // CREATE — the first bike becomes the active one automatically.
  r.post('/', async (req, res) => {
    const body = createBody.parse(req.body)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const { rows: existing } = await client.query('SELECT 1 FROM motorcycles WHERE user_id = $1 LIMIT 1', [req.userId])
      const makeActive = body.isActive ?? existing.length === 0
      // One active bike per rider: clear the old one first (same transaction).
      if (makeActive) await client.query('UPDATE motorcycles SET is_active = FALSE WHERE user_id = $1 AND is_active', [req.userId])
      const { rows } = await client.query<Row>(
        `INSERT INTO motorcycles (user_id, year, make, model, category, engine_cc, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
        [req.userId, body.year, body.make, body.model, body.category, body.engineCc ?? null, makeActive],
      )
      await client.query('COMMIT')
      res.status(201).json({ motorcycle: present(rows[0]) })
    } catch (err) {
      await client.query('ROLLBACK')
      translate(err)
    } finally {
      client.release()
    }
  })

  // UPDATE — any subset of fields.
  r.patch('/:id', async (req, res) => {
    const id = idParam(req.params.id, 'Motorcycle')
    const body = updateBody.parse(req.body)
    if (Object.keys(body).length === 0) throw badRequest('Send at least one field to change.')
    // Column names come from this fixed map (never from the request); values go
    // in as $n parameters.
    const columnOf = { year: 'year', make: 'make', model: 'model', category: 'category', engineCc: 'engine_cc', isActive: 'is_active' } as const
    const sets: string[] = []
    const values: unknown[] = []
    for (const key of Object.keys(columnOf) as (keyof typeof columnOf)[]) {
      if (body[key] === undefined) continue
      values.push(body[key])
      sets.push(`${columnOf[key]} = $${values.length}`)
    }
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      if (body.isActive === true) {
        await client.query('UPDATE motorcycles SET is_active = FALSE WHERE user_id = $1 AND is_active AND id <> $2', [req.userId, id])
      }
      values.push(id, req.userId)
      const { rows } = await client.query<Row>(
        `UPDATE motorcycles SET ${sets.join(', ')}, updated_at = now()
         WHERE id = $${values.length - 1} AND user_id = $${values.length} RETURNING ${COLUMNS}`,
        values,
      )
      if (!rows[0]) throw notFound('Motorcycle')
      await client.query('COMMIT')
      res.json({ motorcycle: present(rows[0]) })
    } catch (err) {
      await client.query('ROLLBACK')
      translate(err)
    } finally {
      client.release()
    }
  })

  // DELETE — if the active bike is removed, the oldest remaining one becomes
  // active, so a rider with bikes always has one selected.
  r.delete('/:id', async (req, res) => {
    const id = idParam(req.params.id, 'Motorcycle')
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query<{ is_active: boolean }>('DELETE FROM motorcycles WHERE id = $1 AND user_id = $2 RETURNING is_active', [id, req.userId])
      if (!rows[0]) throw notFound('Motorcycle')
      if (rows[0].is_active) {
        await client.query(
          `UPDATE motorcycles SET is_active = TRUE, updated_at = now()
            WHERE id = (SELECT id FROM motorcycles WHERE user_id = $1 ORDER BY created_at, id LIMIT 1)`,
          [req.userId],
        )
      }
      await client.query('COMMIT')
      res.status(204).end()
    } catch (err) {
      await client.query('ROLLBACK')
      translate(err)
    } finally {
      client.release()
    }
  })

  return r
}
