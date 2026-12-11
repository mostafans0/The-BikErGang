// Business rules for a saved outfit. The server does not trust the browser:
// it re-validates every item against the shop catalog and RE-COMPUTES the
// fit/look scores itself, using the same deterministic fit engine the Fitting
// Room uses in the browser (src/features/fitting-room/fit.ts) — one source of
// truth, shared by client and server.
import { buildWardrobe, type WardrobeItem } from '../../src/features/fitting-room/catalog.ts'
import { assessOutfit, engineSize } from '../../src/features/fitting-room/fit.ts'
import type { AvatarProfile, OutfitAssessment, Size, Slot } from '../../src/features/fitting-room/types.ts'
import { badRequest, type FieldErrors } from './errors.ts'

export const SLOTS: Slot[] = ['helmet', 'jacket', 'back', 'gloves', 'pants', 'boots']

export type Measurements = { heightCm: number; chestCm: number; waistCm: number; hipCm: number }
export type ItemInput = { slot: Slot; productSlug: string; colorName: string; size: string }
/** `size` is the product's own size ("L", or EU "44" for boots); `fitSize` is it on the engine's scale. */
export type ResolvedItem = ItemInput & { fitSize: Size; productName: string; colorHex: string }

// Catalog lookup: slug → wearable product (with its slot, colourways, sizes).
const wardrobe = buildWardrobe()
const bySlug = new Map<string, WardrobeItem>()
for (const slot of SLOTS) for (const item of wardrobe[slot]) bySlug.set(item.slug, item)

/** Check every item against the catalog. Throws a 400 listing each bad field. */
export function resolveItems(items: ItemInput[]): ResolvedItem[] {
  const errors: FieldErrors = {}
  const seen = new Set<string>()
  const out: ResolvedItem[] = []
  items.forEach((it, i) => {
    const at = `items.${i}`
    if (seen.has(it.slot)) {
      errors[`${at}.slot`] = `Only one item per slot: "${it.slot}" appears twice.`
      return
    }
    seen.add(it.slot)
    const product = bySlug.get(it.productSlug)
    if (!product) {
      errors[`${at}.productSlug`] = 'This product is not in the catalog.'
      return
    }
    if (product.slot !== it.slot) {
      errors[`${at}.slot`] = `"${product.name}" is worn as "${product.slot}", not "${it.slot}".`
      return
    }
    const color = product.colors.find((c) => c.name === it.colorName)
    if (!color) {
      errors[`${at}.colorName`] = `"${product.name}" does not come in "${it.colorName}".`
      return
    }
    const fitSize = engineSize(it.size)
    if (!product.sizes.includes(it.size) || fitSize === null) {
      errors[`${at}.size`] = `"${product.name}" is not stocked in size "${it.size}" (available: ${product.sizes.join(', ')}).`
      return
    }
    out.push({ ...it, fitSize, productName: product.name, colorHex: color.hex })
  })
  if (Object.keys(errors).length) throw badRequest('Some outfit items are invalid.', errors)
  return out
}

/** Score an outfit on a body — the server-side authority for the saved scores. */
export function scoreOutfit(m: Measurements, items: ResolvedItem[]): OutfitAssessment {
  // The fit engine sizes from chest, waist and height; the remaining profile
  // fields are not used for scoring.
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
  return assessOutfit(
    profile,
    items.map((it) => ({ slot: it.slot, name: it.productName, color: it.colorHex, size: it.fitSize })),
  )
}
