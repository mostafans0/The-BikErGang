// Saved-outfit helpers for the My outfits page: resolve each stored item
// against today's catalogue (a saved outfit can outlive a product), and build
// cart lines, share links, copies and comparisons from it. Pure functions — no
// React — so stale data can never crash the page.
import { getProduct, type Product } from '@/data/catalog'
import { buildWardrobe, type WardrobeItem } from '@/features/fitting-room/catalog'
import { assessOutfit, engineSize, SLOT_LABEL } from '@/features/fitting-room/fit'
import type { SharedPiece } from '@/features/fitting-room/share'
import type { AvatarProfile, OutfitAssessment, OutfitPiece, Slot } from '@/features/fitting-room/types'
import type { CartLineInput } from '@/features/shop/cart'
import type { Outfit, OutfitItem } from '@/lib/api'

export const SLOT_ORDER: Slot[] = ['helmet', 'jacket', 'back', 'gloves', 'pants', 'boots']
const NAME_MAX = 60

// The fitting-room wardrobe is exactly what the server validates saved items
// against (server/src/outfitRules.ts), so resolving against it here predicts
// what the server will accept.
let bySlug: Map<string, WardrobeItem> | null = null
function wardrobeItem(slug: string): WardrobeItem | undefined {
  if (!bySlug) {
    bySlug = new Map()
    const w = buildWardrobe()
    for (const slot of SLOT_ORDER) for (const it of w[slot]) bySlug.set(it.slug, it)
  }
  return bySlug.get(slug)
}

export type ResolvedItem = {
  item: OutfitItem
  /** The catalogue product, if it still exists at all (even if no longer listed). */
  product?: Product
  /** The fitting-room product — present only when the item is still available. */
  wear?: WardrobeItem
  /** Usable: in the catalogue, offered in the fitting room, worn in this slot. */
  available: boolean
  /** Why it is unavailable (for the "no longer available" note). */
  note?: string
  slotLabel: string
}

export function resolveItem(item: OutfitItem): ResolvedItem {
  const product = getProduct(item.productSlug)
  const wear = wardrobeItem(item.productSlug)
  const slotLabel = SLOT_LABEL[item.slot as Slot] ?? item.slot
  if (!product) return { item, available: false, note: 'No longer available — this product has left the catalogue.', slotLabel }
  if (!wear || wear.slot !== item.slot) {
    return { item, product, available: false, note: 'No longer available — not offered in the shop or fitting room any more.', slotLabel }
  }
  return { item, product, wear, available: true, slotLabel }
}

export const resolveOutfit = (o: Outfit): ResolvedItem[] => (Array.isArray(o.items) ? o.items : []).map(resolveItem)

export const displayName = (r: ResolvedItem): string => r.wear?.name ?? r.product?.name ?? r.item.productSlug

/** A cart line for an available item: its saved colour and size when the
 *  product still has them (otherwise the first colour / no size). */
export function cartInput(r: ResolvedItem): CartLineInput | null {
  if (!r.available || !r.product) return null
  const p = r.product
  return {
    slug: p.slug,
    color: p.colors.includes(r.item.colorName) ? r.item.colorName : p.colors[0],
    size: p.sizes.includes(r.item.size) ? r.item.size : undefined,
    addedFrom: 'outfit',
  }
}

/** Only products, colours and sizes of available items — never measurements. */
export const sharePieces = (items: ResolvedItem[]): SharedPiece[] =>
  items.filter((r) => r.available).map((r) => ({ slug: r.item.productSlug, colorName: r.item.colorName, size: r.item.size }))

/** The item list to send back to the server (the stored fields only). */
export const toItems = (items: ResolvedItem[]): OutfitItem[] =>
  items.map(({ item }) => ({ slot: item.slot, productSlug: item.productSlug, colorName: item.colorName, size: item.size }))

/** Sizes the server accepts for this product (on the fit engine's scale). */
export const sizeOptions = (r: ResolvedItem): string[] => (r.wear?.sizes ?? []).filter((s) => engineSize(s) !== null)
export const colorOptions = (r: ResolvedItem): string[] => (r.wear?.colors ?? []).map((c) => c.name)

/** "<name> (copy)", then "(copy 2)", … — unique among the rider's outfits
 *  (case-insensitively, like the server's constraint) and within 60 characters. */
export function copyName(name: string, existing: string[]): string {
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()))
  for (let i = 1; i < 1000; i++) {
    const suffix = i === 1 ? ' (copy)' : ` (copy ${i})`
    const candidate = name.trim().slice(0, NAME_MAX - suffix.length).trimEnd() + suffix
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
  return `${name.slice(0, NAME_MAX - 14)} (copy ${Date.now() % 100000})`
}

export const itemPrice = (r: ResolvedItem): number | null => (r.available && r.product ? r.product.price : null)
export const totalPrice = (items: ResolvedItem[]): number => items.reduce((s, r) => s + (itemPrice(r) ?? 0), 0)

/** The fit engine's per-piece explanation for a saved outfit on its own saved
 *  measurements — the same engine and inputs the server scores with. Null if
 *  there is nothing it can assess. Never throws. */
export function explainOutfit(o: Outfit, items: ResolvedItem[]): OutfitAssessment | null {
  try {
    const m = o.measurements
    const pieces: OutfitPiece[] = []
    for (const r of items) {
      if (!r.available || !r.wear) continue
      const size = engineSize(r.item.size)
      if (!size) continue
      const color = r.wear.colors.find((c) => c.name === r.item.colorName)?.hex ?? r.wear.colors[0]?.hex ?? '#000000'
      pieces.push({ slot: r.item.slot as Slot, name: r.wear.name, color, size })
    }
    if (!pieces.length) return null
    const profile: AvatarProfile = {
      heightCm: m.heightCm,
      chestCm: m.chestCm,
      waistCm: m.waistCm,
      hipCm: m.hipCm,
      shoulderCm: 0,
      inseamCm: 0,
      torsoCm: 0,
      sleeveCm: 0,
      appearance: { skinTone: '#000000', build: 'regular' },
      confidence: 1,
      notes: [],
      source: 'manual',
    }
    return assessOutfit(profile, pieces)
  } catch {
    return null
  }
}
