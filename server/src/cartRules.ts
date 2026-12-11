// Business rules for the shopping cart. Like outfits, the server does not trust
// the browser: every line is checked against the shop catalog (the same
// `src/data/catalog.ts` module the frontend uses — one source of truth), and
// prices are looked up here on every read, never taken from a request.
import { getProduct, products, type Product } from '../../src/data/catalog.ts'
import type { FieldErrors } from './errors.ts'

export const MAX_QTY = 99
export const CURRENCY = 'EGP'

// Products a rider can ADD: the shop catalogue (what the shop lists).
const shopBySlug = new Map<string, Product>(products.map((p) => [p.slug, p]))

/** A product the shop currently sells, or undefined. */
export const shopProduct = (slug: string): Product | undefined => shopBySlug.get(slug)
/** Any known product — so a line added before a product was delisted still prices. */
export const anyProduct = (slug: string): Product | undefined => getProduct(slug)

export type Variant = { productSlug: string; color: string; size: string }

/**
 * Check a variant against a product. Colour and size are REQUIRED whenever the
 * product offers them, and must be one of the product's own values (exact
 * match). Nothing is guessed or defaulted. Returns field errors (empty = valid),
 * keyed with `prefix` (e.g. "items.2.").
 */
export function variantErrors(product: Product | undefined, v: Variant, prefix = ''): FieldErrors {
  if (!product) return { [`${prefix}productSlug`]: 'This product is not in the shop catalog.' }
  const errors: FieldErrors = {}
  if (product.colors.length) {
    if (!v.color) errors[`${prefix}color`] = `Choose a colour (available: ${product.colors.join(', ')}).`
    else if (!product.colors.includes(v.color)) errors[`${prefix}color`] = `"${product.name}" does not come in "${v.color}" (available: ${product.colors.join(', ')}).`
  } else if (v.color) {
    errors[`${prefix}color`] = `"${product.name}" has no colour options.`
  }
  if (product.sizes.length) {
    if (!v.size) errors[`${prefix}size`] = `Choose a size (available: ${product.sizes.join(', ')}).`
    else if (!product.sizes.includes(v.size)) errors[`${prefix}size`] = `"${product.name}" is not stocked in size "${v.size}" (available: ${product.sizes.join(', ')}).`
  } else if (v.size) {
    errors[`${prefix}size`] = `"${product.name}" has no sizes.`
  }
  return errors
}

export type CartRow = { id: string; product_slug: string; color: string; size: string; quantity: number }

/** A stored line, priced from the catalog. */
export function presentItem(row: CartRow) {
  const p = anyProduct(row.product_slug)
  const unitPrice = p ? p.price : null
  return {
    id: row.id,
    productSlug: row.product_slug,
    name: p?.name ?? row.product_slug,
    image: p?.image ?? null,
    color: row.color || null,
    size: row.size || null,
    quantity: row.quantity,
    unitPrice,
    lineTotal: unitPrice === null ? null : unitPrice * row.quantity,
    // false only if the product vanished from the catalog snapshot entirely;
    // such a line is shown but not counted in the subtotal.
    available: p !== undefined,
  }
}

export function presentCart(rows: CartRow[]) {
  const items = rows.map(presentItem)
  return {
    items,
    subtotal: items.reduce((sum, i) => sum + (i.lineTotal ?? 0), 0),
    currency: CURRENCY,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
  }
}
