// Fitting Room — turn a catalog product into a WEARABLE spec.
//
// Every wearable product in the catalog has structured data (a sub-type such as
// "Adventure jacket" / "Summer glove" / "Urban riding shoe", a material, and
// colourways). This maps it to the parameters the 3D studio needs to dress the
// avatar in THAT product: garment cut (hem length, cuff length, boot height),
// surface finish (leather / textile / laminate / mesh …) and a two-tone colour
// scheme. Pure + deterministic, so it is unit-testable and the same product
// always renders the same way.
import type { Product } from '../../data/catalog'
import type { Slot } from './types'

export type Finish =
  | 'leather' // cowhide: smooth, semi-gloss, clear-coated
  | 'goatskin' // glove leather: softer, slightly rougher
  | 'textile' // woven polyester: matte with a soft sheen
  | 'cordura' // abrasion nylon: matte, ripstop grid
  | 'laminate' // waterproof membrane: glossy, taped
  | 'mesh' // perforated airflow panels
  | 'microfiber' // boot synthetic: fine matte
  | 'polycarbonate' // helmet / armour shell: glossy paint
  | 'abs' // helmet shell: glossy paint, a touch softer
  | 'carbon' // carbon composite: visible weave under clear coat
  | 'tpu' // soft armour: satin rubbery

export type JacketStyle = 'leather' | 'adventure' | 'textile' | 'mesh' | 'touring' | 'base' | 'rain'
export type GloveStyle = 'adventure' | 'summer' | 'sport' | 'winter' | 'touring' | 'waterproof'
export type BootStyle = 'adventure' | 'urban' | 'riding' | 'sport' | 'touring'
export type HelmetStyle = 'modular' | 'urban' | 'fullface' | 'adventure' | 'open'
export type ProtectionStyle = 'chest' | 'body' | 'knee' | 'elbow' | 'back' | 'shirt'

/** Geometry/look parameters for each slot (metres, in the avatar's bind space). */
export type WearSpec =
  | { slot: 'jacket'; style: JacketStyle; finish: Finish; hem: number; ease: number }
  | { slot: 'pants'; style: 'trouser'; finish: Finish; ease: number; drape: number }
  | { slot: 'gloves'; style: GloveStyle; finish: Finish; cuff: number; ease: number }
  | { slot: 'boots'; style: BootStyle; finish: Finish; shaft: number; ease: number }
  | { slot: 'helmet'; style: HelmetStyle; finish: Finish }
  | { slot: 'back'; style: ProtectionStyle; finish: Finish }

/** A colourway split into the roles a garment's parts are painted with. */
export type ColorScheme = { base: string; accent: string; twoTone: boolean }

// Colour-name → hex. Kept in one place so swatches, scoring and 3D agree.
export const COLOR_HEX: Record<string, string> = {
  Black: '#17191d',
  Navy: '#1f2a44',
  Grey: '#474c54',
  Gray: '#474c54',
  Sand: '#c3a06a',
  Olive: '#565a39',
  White: '#e8e9eb',
  Red: '#c0392b',
  Blue: '#2f4a7a',
  Brown: '#6b4a32',
  'Hi-Viz': '#cdd94a',
}
const FALLBACK = '#3a3f47'

/** "Black/Red" → base Black + accent Red; "Navy" → base Navy + a tonal accent. */
export function colorScheme(name: string): ColorScheme {
  const parts = name.split('/').map((s) => s.trim()).filter(Boolean)
  const base = COLOR_HEX[parts[0]] ?? FALLBACK
  if (parts.length > 1) return { base, accent: COLOR_HEX[parts[1]] ?? FALLBACK, twoTone: true }
  return { base, accent: tonalAccent(base), twoTone: false }
}

// Single-colour products still have trim: a quieter tone of the same colour
// (lighter on dark colours, darker on light ones).
function tonalAccent(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  const k = lum < 0.35 ? 1.9 : 0.62
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(lum < 0.35 ? v * k + 18 : v * k)))
  return '#' + [c(r), c(g), c(b)].map((v) => v.toString(16).padStart(2, '0')).join('')
}

function finishOf(material: string): Finish {
  const m = material.toLowerCase()
  if (m.includes('goat')) return 'goatskin'
  if (m.includes('leather')) return 'leather'
  if (m.includes('cordura')) return 'cordura'
  if (m.includes('laminate') || m.includes('waterproof')) return 'laminate'
  if (m.includes('mesh')) return 'mesh'
  if (m.includes('microfib')) return 'microfiber'
  if (m.includes('carbon')) return 'carbon'
  if (m.includes('polycarb')) return 'polycarbonate'
  if (m.includes('abs')) return 'abs'
  if (m.includes('tpu')) return 'tpu'
  return 'textile'
}

const has = (name: string, re: RegExp) => re.test(name.toLowerCase())

/** The wearable spec for a product on a given slot. */
export function wearSpecFor(p: Pick<Product, 'name' | 'material'>, slot: Slot): WearSpec {
  const n = p.name
  const finish = finishOf(p.material)
  switch (slot) {
    case 'jacket': {
      // Cut by type: sport/leather jackets are short at the waist; touring and
      // adventure jackets are longer 3/4 cuts; rain shells are loose and long;
      // base layers are close-fitting and slightly shorter.
      if (has(n, /base layer/)) return { slot, style: 'base', finish: finish === 'leather' ? 'textile' : finish, hem: -0.015, ease: -0.006 }
      if (has(n, /rain/)) return { slot, style: 'rain', finish: 'laminate', hem: 0.085, ease: 0.006 }
      if (has(n, /adventure/)) return { slot, style: 'adventure', finish, hem: 0.07, ease: 0.003 }
      if (has(n, /touring/)) return { slot, style: 'touring', finish, hem: 0.06, ease: 0.002 }
      if (has(n, /mesh/)) return { slot, style: 'mesh', finish: 'mesh', hem: 0.025, ease: 0 }
      if (has(n, /leather/)) return { slot, style: 'leather', finish, hem: 0.03, ease: 0 }
      return { slot, style: 'textile', finish, hem: 0.035, ease: 0.001 }
    }
    case 'pants':
      // Riding trousers are cut with room in the leg (more for textile and
      // waterproof over-trousers, least for leather), not skin-tight.
      return {
        slot, style: 'trouser', finish, ease: 0,
        drape: finish === 'leather' ? 0.004 : finish === 'laminate' ? 0.013 : 0.009,
      }
    case 'gloves': {
      // Cuff length beyond the wrist: summer gloves stop at the wrist, touring
      // gloves are mid-cuff, sport/adventure/winter/waterproof are gauntlets.
      if (has(n, /summer/)) return { slot, style: 'summer', finish, cuff: 0.035, ease: 0 }
      if (has(n, /touring/)) return { slot, style: 'touring', finish, cuff: 0.075, ease: 0.0005 }
      if (has(n, /winter/)) return { slot, style: 'winter', finish, cuff: 1, ease: 0.003 }
      if (has(n, /waterproof/)) return { slot, style: 'waterproof', finish, cuff: 1, ease: 0.0015 }
      if (has(n, /sport/)) return { slot, style: 'sport', finish, cuff: 1, ease: 0 }
      return { slot, style: 'adventure', finish, cuff: 1, ease: 0.001 }
    }
    case 'boots': {
      // Shaft height above the ground (template boot is ~0.25 m tall).
      if (has(n, /shoe/)) return { slot, style: 'urban', finish, shaft: 0.13, ease: 0 }
      if (has(n, /riding boot/)) return { slot, style: 'riding', finish, shaft: 0.19, ease: 0 }
      if (has(n, /sport/)) return { slot, style: 'sport', finish, shaft: 1, ease: 0 }
      if (has(n, /adventure/)) return { slot, style: 'adventure', finish, shaft: 1, ease: 0.003 }
      return { slot, style: 'touring', finish, shaft: 1, ease: 0.0015 }
    }
    case 'helmet': {
      if (has(n, /modular/)) return { slot, style: 'modular', finish }
      if (has(n, /open/)) return { slot, style: 'open', finish }
      if (has(n, /adventure/)) return { slot, style: 'adventure', finish }
      if (has(n, /urban/)) return { slot, style: 'urban', finish }
      return { slot, style: 'fullface', finish }
    }
    case 'back': {
      if (has(n, /chest/)) return { slot, style: 'chest', finish }
      if (has(n, /knee/)) return { slot, style: 'knee', finish }
      if (has(n, /elbow/)) return { slot, style: 'elbow', finish }
      if (has(n, /armou?red shirt/)) return { slot, style: 'shirt', finish }
      if (has(n, /body armou?r/)) return { slot, style: 'body', finish }
      return { slot, style: 'back', finish }
    }
  }
}

/** Stable key for the GEOMETRY a spec produces (colour changes don't re-build). */
export function shapeKey(s: WearSpec | undefined): string {
  if (!s) return '-'
  switch (s.slot) {
    case 'jacket': return `j:${s.style}:${s.hem}:${s.ease}`
    case 'pants': return `p:${s.ease}:${s.drape}`
    case 'gloves': return `g:${s.cuff}:${s.ease}`
    case 'boots': return `b:${s.shaft}:${s.ease}`
    case 'helmet': return `h:${s.style}`
    case 'back': return `x:${s.style}`
  }
}
