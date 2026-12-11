// Cart model: one line per product VARIANT (slug + colour + size).
//
// The store (src/store.tsx) is the single source of truth; this module holds the
// pure pieces — types, the variant key, validation, the one-time migration from
// the old `bg.cart` format, and the add/merge rules — so they can be reasoned
// about (and tested) without React.
import { getProduct } from '@/data/catalog'

export type CartSource = 'shop' | 'fitting-room' | 'outfit'

export type CartLine = {
  /** Stable variant identity: `${slug}|${color}|${size}` (see lineKey). */
  key: string
  slug: string
  color?: string
  size?: string
  qty: number
  addedFrom?: CartSource
  /** Signed-in (server) cart only: the line's id in PostgreSQL and the prices
   *  the API computed from the catalog. Never stored in localStorage. */
  id?: string
  unitPrice?: number | null
  lineTotal?: number | null
}

/** What callers pass to add something; `qty` defaults to 1. */
export type CartLineInput = {
  slug: string
  color?: string
  size?: string
  qty?: number
  addedFrom?: CartSource
}

export type AddResult =
  | { status: 'added'; line: CartLine }
  | { status: 'increased'; line: CartLine }
  | { status: 'invalid'; reason: string }

export type AddManyResult = { added: CartLine[]; skipped: CartLine[]; invalid: CartLineInput[] }

export const CART_KEY = 'bg.cart.v2'
/** The pre-variant format: Record<slug, qty>. Read once, then removed. */
export const LEGACY_CART_KEY = 'bg.cart'
export const MAX_QTY = 99

const SOURCES: readonly CartSource[] = ['shop', 'fitting-room', 'outfit']

/** Empty strings count as "not chosen", so '' and undefined give the same key. */
const clean = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

export function lineKey(slug: string, color?: string, size?: string): string {
  return `${slug}|${color ?? ''}|${size ?? ''}`
}

/** Turn untrusted input (a caller, or JSON from localStorage) into a valid line,
 *  or null when the product is unknown or the quantity is not a positive number. */
export function normalizeLine(input: unknown): CartLine | null {
  if (!input || typeof input !== 'object') return null
  const o = input as Record<string, unknown>
  const slug = clean(o.slug)
  if (!slug || !getProduct(slug)) return null
  const rawQty = o.qty === undefined ? 1 : Number(o.qty)
  if (!Number.isFinite(rawQty) || rawQty < 1) return null
  const color = clean(o.color)
  const size = clean(o.size)
  const addedFrom = SOURCES.includes(o.addedFrom as CartSource) ? (o.addedFrom as CartSource) : undefined
  return {
    key: lineKey(slug, color, size),
    slug,
    color,
    size,
    qty: Math.min(MAX_QTY, Math.floor(rawQty)),
    ...(addedFrom ? { addedFrom } : {}),
  }
}

/** Validate a stored list; duplicate keys (hand-edited storage) are merged. */
export function sanitizeLines(raw: unknown): CartLine[] {
  if (!Array.isArray(raw)) return []
  const out: CartLine[] = []
  for (const item of raw) {
    const line = normalizeLine(item)
    if (!line) continue
    const existing = out.find((l) => l.key === line.key)
    if (existing) existing.qty = Math.min(MAX_QTY, existing.qty + line.qty)
    else out.push(line)
  }
  return out
}

/** Old `bg.cart` = { [slug]: qty }. Unknown slugs and garbage values are dropped;
 *  migrated lines have no colour/size (the old cart never recorded them). */
export function migrateLegacyCart(raw: unknown): CartLine[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  return sanitizeLines(Object.entries(raw as Record<string, unknown>).map(([slug, qty]) => ({ slug, qty })))
}

function readJson(key: string): unknown {
  try {
    const s = localStorage.getItem(key)
    return s ? (JSON.parse(s) as unknown) : undefined
  } catch {
    return undefined // unreadable storage or corrupt JSON — treat as absent
  }
}

/** Initial cart: the v2 list if present; otherwise a one-time migration of the
 *  legacy cart (which is then written as v2 and the old key removed). */
export function loadCart(): CartLine[] {
  const v2 = readJson(CART_KEY)
  if (v2 !== undefined) return sanitizeLines(v2)
  const legacy = readJson(LEGACY_CART_KEY)
  if (legacy === undefined) return []
  const lines = migrateLegacyCart(legacy)
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(lines))
    localStorage.removeItem(LEGACY_CART_KEY)
  } catch {
    /* private mode / quota — the store's save effect will retry the write */
  }
  return lines
}

export function saveCart(lines: CartLine[]): void {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(lines))
  } catch {
    /* ignore quota / private-mode errors */
  }
}

/** Explicit add: same variant → quantity goes up; a new variant → a new line. */
export function addLine(lines: CartLine[], input: CartLineInput): { lines: CartLine[]; result: AddResult } {
  const line = normalizeLine(input)
  if (!line) return { lines, result: { status: 'invalid', reason: 'That product is no longer available.' } }
  const existing = lines.find((l) => l.key === line.key)
  if (!existing) return { lines: [...lines, line], result: { status: 'added', line } }
  const merged = { ...existing, qty: Math.min(MAX_QTY, existing.qty + line.qty) }
  return { lines: lines.map((l) => (l.key === line.key ? merged : l)), result: { status: 'increased', line: merged } }
}

/** Bulk add (a whole outfit): variants already in the cart are SKIPPED, not
 *  increased, so adding the same outfit twice never changes quantities. */
export function addManyLines(lines: CartLine[], inputs: CartLineInput[]): { lines: CartLine[]; result: AddManyResult } {
  const result: AddManyResult = { added: [], skipped: [], invalid: [] }
  let next = lines
  for (const input of inputs) {
    const line = normalizeLine(input)
    if (!line) {
      result.invalid.push(input)
      continue
    }
    const existing = next.find((l) => l.key === line.key)
    if (existing) {
      result.skipped.push(existing)
      continue
    }
    next = [...next, line]
    result.added.push(line)
  }
  return { lines: next, result }
}

/** Change a line's colour/size. If that variant is already a line, the two merge. */
export function changeVariant(lines: CartLine[], key: string, color?: string, size?: string): CartLine[] {
  const line = lines.find((l) => l.key === key)
  if (!line) return lines
  const nextKey = lineKey(line.slug, clean(color), clean(size))
  if (nextKey === key) return lines
  const target = lines.find((l) => l.key === nextKey)
  if (target) {
    return lines
      .filter((l) => l.key !== key)
      .map((l) => (l.key === nextKey ? { ...l, qty: Math.min(MAX_QTY, l.qty + line.qty) } : l))
  }
  return lines.map((l) => (l.key === key ? { ...l, key: nextKey, color: clean(color), size: clean(size) } : l))
}

/** How a variant relates to the cart: the exact variant, another colour/size of
 *  the same product, or not at all. */
export type CartMatch = 'exact' | 'other' | 'none'
export function matchInCart(lines: CartLine[], slug: string, color?: string, size?: string): CartMatch {
  const key = lineKey(slug, clean(color), clean(size))
  if (lines.some((l) => l.key === key)) return 'exact'
  return lines.some((l) => l.slug === slug) ? 'other' : 'none'
}

/** "2 added · 1 already in cart" — the feedback line for a bulk add. */
export function describeAddMany(r: AddManyResult, extraSkipped = 0): string {
  const parts: string[] = []
  if (r.added.length) parts.push(`${r.added.length} added`)
  if (r.skipped.length) parts.push(`${r.skipped.length} already in cart`)
  const unavailable = r.invalid.length + extraSkipped
  if (unavailable) parts.push(`${unavailable} no longer available`)
  return parts.length ? parts.join(' · ') : 'Nothing to add'
}

/** Feedback for a single explicit add. */
export function describeAdd(r: AddResult, name: string): string {
  if (r.status === 'invalid') return r.reason
  return r.status === 'added' ? `Added ${name} to your cart` : `Already in your cart — quantity now ${r.line.qty}`
}

/** "Black/Red · L" — a variant's label, or '' when neither is chosen. */
export function variantLabel(color?: string, size?: string): string {
  return [color, size ? `Size ${size}` : undefined].filter(Boolean).join(' · ')
}

/** Why a variant cannot go into the ACCOUNT (server) cart, or null if it can.
 *  Mirrors the API's rule: colour and size are required whenever the product
 *  offers them, and must be one of the product's own values. Nothing is guessed. */
export function variantProblem(slug: string, color?: string, size?: string): string | null {
  const p = getProduct(slug)
  if (!p) return 'That product is no longer available.'
  if (p.colors.length && (!color || !p.colors.includes(color))) return 'Choose a colour first.'
  if (p.sizes.length && (!size || !p.sizes.includes(size))) return 'Choose a size first.'
  return null
}
