// Fitting Room — map the REAL shop catalog onto wearable gear slots, so the
// studio dresses the avatar in actual products (real names, colourways, sizes),
// each rendered as its category's 3D model recoloured to the chosen variant.
import { products, type Product } from '../../data/catalog'
import type { Slot } from './types'
import { COLOR_HEX, colorScheme, wearSpecFor, type WearSpec } from './wearable'
import photoPalettes from './photo-palettes.json'
import { isCurated } from '../../data/curated'

/** A colourway: `hex` is the main colour (swatch/scoring), `accent` the trim. */
export type ColorOption = { name: string; hex: string; accent: string; twoTone: boolean }
export type WardrobeItem = {
  slug: string
  name: string
  brand: string
  slot: Slot
  colors: ColorOption[]
  sizes: string[]
  image: string
  glb: string // generated 3D model derived from the product image (product-page viewer)
  wear: WearSpec // how the avatar wears it (cut, finish) — see wearable.ts
  /** Optional dedicated rigged model for THIS product (drop-in realism upgrade):
   *  /models/wear/<slug>.glb, authored on the avatar skeleton. When present it
   *  replaces the parametric template. Listed in public/models/wear/index.json. */
  wearGlb: string
}

// /products/<cat>/<name>.webp  ->  /models/products/<cat>/<name>.glb
export function glbForImage(image: string): string {
  return image.replace('/products/', '/models/products/').replace(/\.(webp|jpg|jpeg|png)$/i, '.glb')
}

/** Colours read from each torso product's own photo (bikergang-img2mesh/photo_palettes.py):
 *  the main colour and, where the photo shows one, the second panel colour
 *  (e.g. black yokes and side panels on an olive jacket). */
type PhotoPalette = { shown: string; base: string; accent: string | null; twoTone: boolean; photoMatchesShown: boolean }
const PHOTO = photoPalettes as Record<string, PhotoPalette>

const isDark = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 70
}

function colorOption(name: string, slug?: string): ColorOption {
  const s = colorScheme(name)
  const ph = slug ? PHOTO[slug] : undefined
  if (ph) {
    // The colourway in the photo: use the photographed colours as they are.
    if (ph.shown === name && ph.photoMatchesShown) {
      return ph.accent
        ? { name, hex: ph.base, accent: ph.accent, twoTone: true }
        : { name, hex: ph.base, accent: s.accent, twoTone: s.twoTone }
    }
    // Another single-colour colourway of a product photographed with DARK panels
    // (black yokes, side panels): same cut, so keep those panels.
    if (!s.twoTone && ph.accent && isDark(ph.accent) && !isDark(s.base)) {
      return { name, hex: s.base, accent: ph.accent, twoTone: true }
    }
  }
  return { name, hex: s.base, accent: s.accent, twoTone: s.twoTone }
}
export { COLOR_HEX }

const PANT_RE = /\b(pant|trouser|jean|legging|denim|kevlar|cargo)\b/i

/** Which wearable slot a product occupies, or null if it isn't worn on the body. */
export function slotForProduct(p: Pick<Product, 'category' | 'name'>): Slot | null {
  const c = p.category.toLowerCase()
  if (c.includes('helmet')) return 'helmet'
  if (c.includes('glove')) return 'gloves'
  if (c.includes('foot') || c.includes('boot') || c.includes('shoe')) return 'boots'
  if (c.includes('protection') || c.includes('armor') || c.includes('armour')) return 'back'
  if (c.includes('apparel') || c.includes('jacket') || c.includes('suit')) {
    return PANT_RE.test(p.name) ? 'pants' : 'jacket'
  }
  return null // luggage, electronics, accessories — not worn on the body
}

function toItem(p: Product): WardrobeItem {
  const slot = slotForProduct(p)!
  const names = p.colors && p.colors.length ? p.colors : ['Black']
  return {
    slug: p.slug,
    name: p.name,
    brand: p.brand,
    slot,
    colors: names.map((n) => colorOption(n, p.slug)),
    sizes: p.sizes && p.sizes.length ? p.sizes : ['S', 'M', 'L', 'XL'],
    image: p.image,
    glb: glbForImage(p.image),
    wear: wearSpecFor(p, slot),
    wearGlb: `/models/wear/${p.slug}.glb`,
  }
}

export type Wardrobe = Record<Slot, WardrobeItem[]>

/** Curated fitting room (quality over quantity): helmets, jackets, trousers and
 *  boots are offered ONLY with their own validated 3D model — no recoloured
 *  generic template stands in for a real product — and products in
 *  curation.json "excluded" are held back with a recorded reason. Gloves have no
 *  product-specific models yet and stay (flagged in curation.json) so complete
 *  outfits can be shown. Excluded products remain in the shop. */
export function isFittingRoomReady(p: Pick<Product, 'slug' | 'name' | 'category'>, _slot: Slot): boolean {
  return isCurated(p) // the same rule decides the shop (src/data/curated.ts)
}

export function buildWardrobe(list: Product[] = products): Wardrobe {
  const out: Wardrobe = { helmet: [], jacket: [], back: [], gloves: [], pants: [], boots: [] }
  for (const p of list) {
    const slot = slotForProduct(p)
    if (slot && isFittingRoomReady(p, slot)) out[slot].push(toItem(p))
  }
  for (const s of Object.keys(out) as Slot[]) out[s].sort((a, b) => a.name.localeCompare(b.name))
  return out
}
