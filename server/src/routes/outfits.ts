// Saved outfits — a Fitting Room outfit kept on the rider's account. Full CRUD,
// every query scoped to the signed-in user. The server validates each item
// against the catalog and computes the scores itself (see outfitRules.ts); the
// client cannot store a score it made up.
import { Router } from 'express'
import type pg from 'pg'
import { z } from 'zod'
import { PG_UNIQUE_VIOLATION, pgCode, pgConstraint } from '../db.ts'
import { badRequest, conflict, notFound } from '../errors.ts'
import type { AuthTools } from '../middleware/auth.ts'
import { resolveItems, scoreOutfit, SLOTS, type Measurements, type ResolvedItem } from '../outfitRules.ts'
import { idParam, text } from '../validation.ts'

const cm = (label: string, lo: number, hi: number) =>
  z.number({ error: `${label} must be a number (cm).` }).int(`${label} must be a whole number of cm.`).min(lo, `${label} must be at least ${lo} cm.`).max(hi, `${label} must be at most ${hi} cm.`)

const measurements = z.object({
  heightCm: cm('Height', 120, 220),
  chestCm: cm('Chest', 60, 170),
  waistCm: cm('Waist', 50, 170),
  hipCm: cm('Hips', 60, 180),
}, { error: 'Measurements are required.' }).strict()

const item = z.object({
  slot: z.enum(SLOTS as [string, ...string[]], { error: `Slot must be one of: ${SLOTS.join(', ')}.` }),
  productSlug: z.string({ error: 'Product is required.' }).min(1).max(120),
  colorName: z.string({ error: 'Colour is required.' }).min(1).max(40),
  size: z.string({ error: 'Size is required.' }).min(1).max(4),
}).strict()
const items = z.array(item, { error: 'Items are required.' }).min(1, 'Add at least one item to the outfit.').max(SLOTS.length)
const name = text('Name', 1, 60)

const createBody = z.object({ name, measurements, items }).strict()
const updateBody = z.object({ name, measurements, items }).partial().strict()

type OutfitRow = {
  id: string; name: string; height_cm: number; chest_cm: number; waist_cm: number; hip_cm: number
  fit_score: number; look_score: number; overall_score: number; grade: string; created_at: Date; updated_at: Date
  items: { slot: string; productSlug: string; colorName: string; size: string }[] | null
}
const present = (o: OutfitRow) => ({
  id: o.id,
  name: o.name,
  measurements: { heightCm: o.height_cm, chestCm: o.chest_cm, waistCm: o.waist_cm, hipCm: o.hip_cm },
  scores: { fit: o.fit_score, look: o.look_score, overall: o.overall_score, grade: o.grade },
  items: o.items ?? [],
  createdAt: o.created_at,
  updatedAt: o.updated_at,
})

// One outfit with its items folded into a JSON array (ordered head to toe).
const SELECT = `
  SELECT o.id, o.name, o.height_cm, o.chest_cm, o.waist_cm, o.hip_cm,
         o.fit_score, o.look_score, o.overall_score, o.grade, o.created_at, o.updated_at,
         (SELECT json_agg(json_build_object('slot', i.slot, 'productSlug', i.product_slug, 'colorName', i.color_name, 'size', i.size)
                          ORDER BY array_position(ARRAY['helmet','jacket','back','gloves','pants','boots'], i.slot))
            FROM outfit_items i WHERE i.outfit_id = o.id) AS items
    FROM outfits o`

function translate(err: unknown): never {
  if (pgCode(err) === PG_UNIQUE_VIOLATION && pgConstraint(err) === 'outfits_unique_name') {
    throw conflict('You already have an outfit with this name.', { name: 'Name already used.' })
  }
  throw err
}

async function insertItems(client: pg.PoolClient, outfitId: string, list: ResolvedItem[]) {
  for (const it of list) {
    await client.query(
      'INSERT INTO outfit_items (outfit_id, slot, product_slug, color_name, size) VALUES ($1, $2, $3, $4, $5)',
      [outfitId, it.slot, it.productSlug, it.colorName, it.size],
    )
  }
}

export function outfitRoutes(pool: pg.Pool, auth: AuthTools) {
  const r = Router()
  r.use(auth.requireAuth)

  const load = async (db: pg.Pool | pg.PoolClient, id: string, userId: string) => {
    const { rows } = await db.query<OutfitRow>(`${SELECT} WHERE o.id = $1 AND o.user_id = $2`, [id, userId])
    return rows[0]
  }

  // READ — all of the rider's outfits, newest first.
  r.get('/', async (req, res) => {
    const { rows } = await pool.query<OutfitRow>(`${SELECT} WHERE o.user_id = $1 ORDER BY o.created_at DESC, o.id`, [req.userId])
    res.json({ outfits: rows.map(present) })
  })

  r.get('/:id', async (req, res) => {
    const row = await load(pool, idParam(req.params.id, 'Outfit'), req.userId!)
    if (!row) throw notFound('Outfit')
    res.json({ outfit: present(row) })
  })

  // CREATE — validate against the catalog, score on the server, store atomically.
  r.post('/', async (req, res) => {
    const body = createBody.parse(req.body)
    const resolved = resolveItems(body.items as never)
    const a = scoreOutfit(body.measurements, resolved)
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const m = body.measurements
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO outfits (user_id, name, height_cm, chest_cm, waist_cm, hip_cm, fit_score, look_score, overall_score, grade)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [req.userId, body.name, m.heightCm, m.chestCm, m.waistCm, m.hipCm, a.fitScore, a.lookScore, a.overall, a.grade],
      )
      await insertItems(client, rows[0].id, resolved)
      const row = await load(client, rows[0].id, req.userId!)
      await client.query('COMMIT')
      res.status(201).json({ outfit: present(row), assessment: { verdict: a.verdictLine, pieces: a.pieces, missing: a.missing } })
    } catch (err) {
      await client.query('ROLLBACK')
      translate(err)
    } finally {
      client.release()
    }
  })

  // UPDATE — rename, and/or replace the items or measurements (scores are
  // always recomputed from whatever the outfit now contains).
  r.patch('/:id', async (req, res) => {
    const outfitId = idParam(req.params.id, 'Outfit')
    const body = updateBody.parse(req.body)
    if (Object.keys(body).length === 0) throw badRequest('Send at least one field to change.')
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      // Lock the row so two concurrent edits cannot interleave.
      const { rows: cur } = await client.query<OutfitRow>(
        'SELECT id, height_cm, chest_cm, waist_cm, hip_cm FROM outfits WHERE id = $1 AND user_id = $2 FOR UPDATE',
        [outfitId, req.userId],
      )
      if (!cur[0]) throw notFound('Outfit')
      const id = cur[0].id

      if (body.name !== undefined) await client.query('UPDATE outfits SET name = $1, updated_at = now() WHERE id = $2', [body.name, id])

      if (body.items !== undefined || body.measurements !== undefined) {
        const m: Measurements = body.measurements ?? { heightCm: cur[0].height_cm, chestCm: cur[0].chest_cm, waistCm: cur[0].waist_cm, hipCm: cur[0].hip_cm }
        let resolved: ResolvedItem[]
        if (body.items !== undefined) {
          resolved = resolveItems(body.items as never)
          await client.query('DELETE FROM outfit_items WHERE outfit_id = $1', [id])
          await insertItems(client, id, resolved)
        } else {
          const { rows: existing } = await client.query<{ slot: string; product_slug: string; color_name: string; size: string }>(
            'SELECT slot, product_slug, color_name, size FROM outfit_items WHERE outfit_id = $1', [id])
          resolved = resolveItems(existing.map((e) => ({ slot: e.slot, productSlug: e.product_slug, colorName: e.color_name, size: e.size })) as never)
        }
        const a = scoreOutfit(m, resolved)
        await client.query(
          `UPDATE outfits SET height_cm = $1, chest_cm = $2, waist_cm = $3, hip_cm = $4,
                  fit_score = $5, look_score = $6, overall_score = $7, grade = $8, updated_at = now() WHERE id = $9`,
          [m.heightCm, m.chestCm, m.waistCm, m.hipCm, a.fitScore, a.lookScore, a.overall, a.grade, id],
        )
      }
      const row = await load(client, id, req.userId!)
      await client.query('COMMIT')
      res.json({ outfit: present(row) })
    } catch (err) {
      await client.query('ROLLBACK')
      translate(err)
    } finally {
      client.release()
    }
  })

  // DELETE — items go with it (ON DELETE CASCADE).
  r.delete('/:id', async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM outfits WHERE id = $1 AND user_id = $2', [idParam(req.params.id, 'Outfit'), req.userId])
    if (!rowCount) throw notFound('Outfit')
    res.status(204).end()
  })

  return r
}
