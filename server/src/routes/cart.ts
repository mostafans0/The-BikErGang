// The shopping cart — persistent, one line per product VARIANT (product +
// colour + size), every query scoped to the signed-in user.
//
// Decisions (documented in server/README.md, "Cart"):
//  * Prices are computed HERE from the catalog on every response; a request
//    cannot carry a price.
//  * Adding a variant that is already in the cart raises its quantity (200);
//    a new variant is a new line (201). Quantities are clamped at 99 rather than
//    refused, matching the frontend's guest cart.
//  * Changing a line's colour/size into a variant that is already in the cart
//    MERGES the two lines (quantities added, clamped at 99).
//  * Adding an outfit adds every piece in ONE transaction. Variants already in
//    the cart are skipped (not increased), so adding the same outfit twice
//    changes nothing. One invalid piece → 400 and nothing is written.
//  * Another rider's line answers 404, exactly like a line that does not exist,
//    so ids of other people's carts cannot be probed.
//  * A cart line id that is not a UUID is a malformed request → 400.
import { Router } from 'express'
import type pg from 'pg'
import { z } from 'zod'
import { PG_UNIQUE_VIOLATION, pgCode } from '../db.ts'
import { AppError, badRequest, notFound, type FieldErrors } from '../errors.ts'
import type { AuthTools } from '../middleware/auth.ts'
import { MAX_QTY, anyProduct, presentCart, presentItem, shopProduct, variantErrors, type CartRow, type Variant } from '../cartRules.ts'
import { isUuid } from '../validation.ts'

const quantity = z
  .number({ error: `Quantity must be a whole number from 1 to ${MAX_QTY}.` })
  .int(`Quantity must be a whole number from 1 to ${MAX_QTY}.`)
  .min(1, `Quantity must be at least 1.`)
  .max(MAX_QTY, `Quantity can be at most ${MAX_QTY}.`)
const slug = z.string({ error: 'Product is required.' }).trim().min(1, 'Product is required.').max(120, 'Product is not in the shop catalog.')
// Optional in the SHAPE; whether the product needs one is checked against the catalog.
const color = z.string({ error: 'Colour must be text.' }).trim().max(40, 'Colour is too long.')
const size = z.string({ error: 'Size must be text.' }).trim().max(8, 'Size is too long.')

const addBody = z.object({ productSlug: slug, color: color.optional(), size: size.optional(), quantity: quantity.optional() }).strict()
const patchBody = z.object({ quantity, color, size }).partial().strict()
const outfitItem = z.object({ productSlug: slug, color: color.optional(), size: size.optional() }).strict()
const outfitBody = z
  .object({
    items: z.array(outfitItem, { error: 'Items must be a list.' }).min(1, 'Add at least one item.').max(20, 'At most 20 items at a time.').optional(),
    outfitId: z.string({ error: 'Outfit id must be text.' }).optional(),
  })
  .strict()

const COLS = 'id, product_slug, color, size, quantity'

/** A cart line id from the URL. Not a UUID → 400 (malformed request). */
function lineId(value: unknown): string {
  if (!isUuid(value)) throw badRequest('That is not a valid cart line id.', { id: 'Must be a cart line id (UUID).' })
  return value
}

function invalid(errors: FieldErrors, message = 'Some fields are invalid.'): void {
  if (Object.keys(errors).length) throw badRequest(message, errors)
}

/** Two requests raced to create the same variant: ask the client to retry. */
function translate(err: unknown): never {
  if (pgCode(err) === PG_UNIQUE_VIOLATION) throw new AppError(409, 'CONFLICT', 'The cart changed at the same time. Please try again.')
  throw err
}

async function loadCart(db: pg.Pool | pg.PoolClient, userId: string) {
  const { rows } = await db.query<CartRow>(`SELECT ${COLS} FROM cart_items WHERE user_id = $1 ORDER BY created_at, id`, [userId])
  return presentCart(rows)
}

/** Run `fn` in a transaction on one connection; roll back on any error. */
async function inTransaction<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const out = await fn(client)
    await client.query('COMMIT')
    return out
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

export function cartRoutes(pool: pg.Pool, auth: AuthTools) {
  const r = Router()
  r.use(auth.requireAuth)

  // READ — the whole cart, priced by the server.
  r.get('/', async (req, res) => {
    res.json(await loadCart(pool, req.userId!))
  })

  // CREATE (or increase) — one variant.
  r.post('/items', async (req, res) => {
    const body = addBody.parse(req.body)
    const v: Variant = { productSlug: body.productSlug, color: body.color ?? '', size: body.size ?? '' }
    invalid(variantErrors(shopProduct(v.productSlug), v))
    const qty = body.quantity ?? 1
    // One atomic statement: insert the line, or raise the existing line's
    // quantity (clamped at 99). `xmax = 0` is true only for a freshly inserted row.
    const { rows } = await pool.query<CartRow & { inserted: boolean }>(
      `INSERT INTO cart_items (user_id, product_slug, color, size, quantity)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, product_slug, color, size)
       DO UPDATE SET quantity = LEAST($6::int, cart_items.quantity + EXCLUDED.quantity), updated_at = now()
       RETURNING ${COLS}, (xmax = 0) AS inserted`,
      [req.userId, v.productSlug, v.color, v.size, qty, MAX_QTY],
    )
    const row = rows[0]
    res.status(row.inserted ? 201 : 200).json({ item: presentItem(row), created: row.inserted, cart: await loadCart(pool, req.userId!) })
  })

  // UPDATE — quantity and/or variant. Moving into an existing variant merges.
  r.patch('/items/:id', async (req, res) => {
    const id = lineId(req.params.id)
    const body = patchBody.parse(req.body)
    if (Object.keys(body).length === 0) throw badRequest('Send at least one field to change (quantity, color or size).')
    try {
      const item = await inTransaction(pool, async (c) => {
        const { rows } = await c.query<CartRow>(`SELECT ${COLS} FROM cart_items WHERE id = $1 AND user_id = $2 FOR UPDATE`, [id, req.userId])
        const cur = rows[0]
        if (!cur) throw notFound('Cart line')
        const next: Variant = {
          productSlug: cur.product_slug,
          color: body.color ?? cur.color,
          size: body.size ?? cur.size,
        }
        const qty = body.quantity ?? cur.quantity
        if (next.color !== cur.color || next.size !== cur.size) {
          // A line already in the cart may have been delisted since; it can
          // still change size/colour within its own product.
          invalid(variantErrors(anyProduct(cur.product_slug), next))
          const { rows: same } = await c.query<CartRow>(
            `SELECT ${COLS} FROM cart_items WHERE user_id = $1 AND product_slug = $2 AND color = $3 AND size = $4 AND id <> $5 FOR UPDATE`,
            [req.userId, next.productSlug, next.color, next.size, cur.id],
          )
          if (same[0]) {
            // MERGE into the existing line, then drop this one.
            await c.query('DELETE FROM cart_items WHERE id = $1', [cur.id])
            const { rows: merged } = await c.query<CartRow>(
              `UPDATE cart_items SET quantity = LEAST($1::int, quantity + $2), updated_at = now() WHERE id = $3 RETURNING ${COLS}`,
              [MAX_QTY, qty, same[0].id],
            )
            return { item: merged[0], merged: true }
          }
        }
        const { rows: updated } = await c.query<CartRow>(
          `UPDATE cart_items SET color = $1, size = $2, quantity = $3, updated_at = now() WHERE id = $4 RETURNING ${COLS}`,
          [next.color, next.size, qty, cur.id],
        )
        return { item: updated[0], merged: false }
      })
      res.json({ item: presentItem(item.item), merged: item.merged, cart: await loadCart(pool, req.userId!) })
    } catch (err) {
      translate(err)
    }
  })

  // DELETE — one line.
  r.delete('/items/:id', async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM cart_items WHERE id = $1 AND user_id = $2', [lineId(req.params.id), req.userId])
    if (!rowCount) throw notFound('Cart line')
    res.status(204).end()
  })

  // DELETE — empty the cart.
  r.delete('/', async (req, res) => {
    await pool.query('DELETE FROM cart_items WHERE user_id = $1', [req.userId])
    res.status(204).end()
  })

  // ADD AN OUTFIT — explicit items, or one of the rider's saved outfits.
  r.post('/outfit', async (req, res) => {
    const body = outfitBody.parse(req.body)
    if ((body.items === undefined) === (body.outfitId === undefined)) {
      throw badRequest('Send either "items" or "outfitId" (exactly one).')
    }
    let list: Variant[]
    if (body.outfitId !== undefined) {
      if (!isUuid(body.outfitId)) throw badRequest('That is not a valid outfit id.', { outfitId: 'Must be an outfit id (UUID).' })
      // Ownership: only the signed-in rider's own outfit (404 otherwise).
      const { rows: owned } = await pool.query('SELECT 1 FROM outfits WHERE id = $1 AND user_id = $2', [body.outfitId, req.userId])
      if (!owned[0]) throw notFound('Outfit')
      const { rows } = await pool.query<{ product_slug: string; color_name: string; size: string }>(
        `SELECT product_slug, color_name, size FROM outfit_items WHERE outfit_id = $1
          ORDER BY array_position(ARRAY['helmet','jacket','back','gloves','pants','boots'], slot)`,
        [body.outfitId],
      )
      list = rows.map((x) => ({ productSlug: x.product_slug, color: x.color_name, size: x.size }))
    } else {
      list = body.items!.map((x) => ({ productSlug: x.productSlug, color: x.color ?? '', size: x.size ?? '' }))
    }

    // Validate EVERYTHING first: one bad piece and nothing is written.
    const errors: FieldErrors = {}
    list.forEach((v, i) => Object.assign(errors, variantErrors(shopProduct(v.productSlug), v, `items.${i}.`)))
    invalid(errors, 'Some outfit items are invalid. Nothing was added.')

    try {
      const result = await inTransaction(pool, async (c) => {
        const added: Variant[] = []
        const skipped: Variant[] = []
        for (const v of list) {
          // Already in the cart (or earlier in this same list) → skipped, not increased.
          const { rowCount } = await c.query(
            `INSERT INTO cart_items (user_id, product_slug, color, size, quantity) VALUES ($1, $2, $3, $4, 1)
             ON CONFLICT (user_id, product_slug, color, size) DO NOTHING`,
            [req.userId, v.productSlug, v.color, v.size],
          )
          ;(rowCount ? added : skipped).push(v)
        }
        return { added, skipped }
      })
      const out = (v: Variant) => ({ productSlug: v.productSlug, color: v.color || null, size: v.size || null })
      res.json({ added: result.added.map(out), skipped: result.skipped.map(out), cart: await loadCart(pool, req.userId!) })
    } catch (err) {
      translate(err)
    }
  })

  return r
}
