// ONE rule for what the store shows (owner's direction 2026-12-11): only products
// that are GOOD and RENDERED — i.e. offered in the Virtual Fitting Room with their
// own validated 3D model — are listed in the shop and the fitting room.
// Gloves have no product-specific models yet; the owner chose to keep the generic
// gloves in both so outfits stay complete. Protection is not offered (owner's call).
// Kept free of imports from data/catalog.ts (which imports this) to avoid a cycle.
import curation from '../features/fitting-room/curation.json'
import wearIndex from '../../public/models/wear/index.json'

const VALIDATED = new Set((wearIndex as (string | { slug: string })[]).map((e) => (typeof e === 'string' ? e : e.slug)))
const EXCLUDED = (curation as { excluded: Record<string, string> }).excluded

type Slotted = { slug: string; name: string; category: string }

/** Which fitting-room slot a product would occupy (mirrors slotForProduct). */
export function curatedSlot(p: Pick<Slotted, 'category' | 'name'>): 'helmet' | 'gloves' | 'boots' | 'back' | 'pants' | 'jacket' | null {
  const c = p.category.toLowerCase()
  if (c.includes('helmet')) return 'helmet'
  if (c.includes('glove')) return 'gloves'
  if (c.includes('foot') || c.includes('boot') || c.includes('shoe')) return 'boots'
  if (c.includes('protection') || c.includes('armor') || c.includes('armour')) return 'back'
  if (c.includes('apparel') || c.includes('jacket') || c.includes('suit')) {
    return /\b(pant|trouser|jean|legging|denim|kevlar|cargo)\b/i.test(p.name) ? 'pants' : 'jacket'
  }
  return null
}

/** Good and rendered: listed in the shop and offered in the fitting room. */
export function isCurated(p: Slotted): boolean {
  const slot = curatedSlot(p)
  if (!slot || slot === 'back') return false
  if (EXCLUDED[p.slug]) return false
  if (slot === 'gloves') return true
  return VALIDATED.has(p.slug)
}
