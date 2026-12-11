// Fitting Room session: what survives a refresh (the avatar profile and the
// outfit on it), and resolving "wear this product in this colour/size" requests
// (from the URL, a saved outfit or the cart) against the wardrobe.
import { closestProductSize, idealSizeFor } from './fit'
import type { ColorOption, Wardrobe, WardrobeItem } from './catalog'
import type { AvatarProfile, Build, Slot } from './types'
import { manualProfile } from './profileStore'

export const FITTING_ROOM_KEY = 'bg.fittingRoom.v1'

/** One worn product as stored: enough to rebuild it from the wardrobe. */
export type StoredPiece = { slug: string; colorName: string; size: string }
export type StoredOutfit = Partial<Record<Slot, StoredPiece>>
export type PoseName = 'relaxed' | 'open' | 'raised'
export type FittingRoomSession = {
  v: 1
  profile: AvatarProfile | null
  outfit: StoredOutfit
  pose?: PoseName
  idle?: boolean
  /** Slots the rider chose themselves; auto-fill actions never change them. */
  explicit?: Slot[]
}

/** A request to wear a product; colour/size are optional hints. */
export type WearRequest = { slug: string; color?: string; size?: string }

const SLOTS: readonly Slot[] = ['helmet', 'jacket', 'back', 'gloves', 'pants', 'boots']
const BUILDS: readonly Build[] = ['slim', 'regular', 'athletic', 'broad']
const POSES: readonly PoseName[] = ['relaxed', 'open', 'raised']

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0

/** Accept a stored profile only if every field the avatar is rebuilt from is sane. */
function validProfile(raw: unknown): AvatarProfile | null {
  if (!raw || typeof raw !== 'object') return null
  const p = raw as Record<string, unknown>
  const nums = ['heightCm', 'shoulderCm', 'chestCm', 'waistCm', 'hipCm', 'inseamCm', 'torsoCm', 'sleeveCm'] as const
  if (!nums.every((k) => isNum(p[k]))) return null
  if (!isNum(p.heightCm) || p.heightCm < 100 || p.heightCm > 240) return null
  const ap = p.appearance as Record<string, unknown> | undefined
  if (!ap || !isStr(ap.skinTone) || !/^#[0-9a-f]{6}$/i.test(ap.skinTone)) return null
  if (!BUILDS.includes(ap.build as Build)) return null
  const confidence = typeof p.confidence === 'number' && p.confidence >= 0 && p.confidence <= 1 ? p.confidence : 0.6
  return {
    heightCm: p.heightCm,
    shoulderCm: p.shoulderCm as number,
    chestCm: p.chestCm as number,
    waistCm: p.waistCm as number,
    hipCm: p.hipCm as number,
    inseamCm: p.inseamCm as number,
    torsoCm: p.torsoCm as number,
    sleeveCm: p.sleeveCm as number,
    appearance: { skinTone: ap.skinTone, build: ap.build as Build },
    confidence,
    notes: Array.isArray(p.notes) ? p.notes.filter(isStr) : [],
    source: p.source === 'photo' ? 'photo' : 'manual',
  }
}

/** Shape-check the stored outfit; whether each product still exists is decided
 *  later against the wardrobe (resolveOutfit), because that needs the profile. */
function validOutfit(raw: unknown): StoredOutfit {
  const out: StoredOutfit = {}
  if (!raw || typeof raw !== 'object') return out
  for (const slot of SLOTS) {
    const piece = (raw as Record<string, unknown>)[slot] as Record<string, unknown> | undefined
    if (piece && isStr(piece.slug)) {
      out[slot] = { slug: piece.slug, colorName: isStr(piece.colorName) ? piece.colorName : '', size: isStr(piece.size) ? piece.size : '' }
    }
  }
  return out
}

export function loadSession(): FittingRoomSession {
  const empty: FittingRoomSession = { v: 1, profile: null, outfit: {} }
  try {
    const s = localStorage.getItem(FITTING_ROOM_KEY)
    if (!s) return empty
    const raw = JSON.parse(s) as Record<string, unknown>
    if (!raw || raw.v !== 1) return empty
    const profile = validProfile(raw.profile)
    return {
      v: 1,
      profile,
      // An outfit without an avatar can't be shown; drop it with the profile.
      outfit: profile ? validOutfit(raw.outfit) : {},
      pose: POSES.includes(raw.pose as PoseName) ? (raw.pose as PoseName) : undefined,
      idle: typeof raw.idle === 'boolean' ? raw.idle : undefined,
      explicit: profile && Array.isArray(raw.explicit) ? SLOTS.filter((s) => (raw.explicit as unknown[]).includes(s)) : undefined,
    }
  } catch {
    return empty
  }
}

export function saveSession(s: FittingRoomSession): void {
  try {
    localStorage.setItem(FITTING_ROOM_KEY, JSON.stringify(s))
  } catch {
    /* ignore quota / private-mode errors */
  }
}

/** The wardrobe item for a slug, in whatever slot it lives. */
export function findWardrobeItem(wardrobe: Wardrobe, slug: string): WardrobeItem | undefined {
  for (const slot of SLOTS) {
    const hit = wardrobe[slot].find((i) => i.slug === slug)
    if (hit) return hit
  }
  return undefined
}

/** The named colourway, or the first one when the name is unknown/missing. */
export function resolveColor(item: WardrobeItem, name?: string): ColorOption {
  return item.colors.find((c) => c.name === name) ?? item.colors[0]
}

/** The requested size if the product is sold in it, otherwise the body's ideal. */
export function resolveSize(item: WardrobeItem, profile: AvatarProfile, size?: string): string {
  if (size && item.sizes.includes(size)) return size
  return closestProductSize(idealSizeFor(item.slot, profile), item.sizes)
}

export type ResolvedPiece = { item: WardrobeItem; color: ColorOption; size: string }
export type ResolveResult = {
  /** What to wear, one per slot (the FIRST request for a slot wins). */
  pieces: Partial<Record<Slot, ResolvedPiece>>
  /** Other requested products that share a slot with a worn one (for a chooser). */
  alternates: Partial<Record<Slot, WearRequest[]>>
  /** Requested slugs the fitting room can't show (unknown or not curated). */
  unsupported: string[]
}

export function resolveRequests(wardrobe: Wardrobe, profile: AvatarProfile, requests: WearRequest[]): ResolveResult {
  const res: ResolveResult = { pieces: {}, alternates: {}, unsupported: [] }
  const seen = new Set<string>()
  for (const req of requests) {
    if (seen.has(req.slug)) continue
    seen.add(req.slug)
    const item = findWardrobeItem(wardrobe, req.slug)
    if (!item) {
      res.unsupported.push(req.slug)
      continue
    }
    if (res.pieces[item.slot]) {
      ;(res.alternates[item.slot] ??= []).push(req)
      continue
    }
    res.pieces[item.slot] = { item, color: resolveColor(item, req.color), size: resolveSize(item, profile, req.size) }
  }
  // A chooser lists every option for the slot, the worn one first.
  for (const slot of Object.keys(res.alternates) as Slot[]) {
    const worn = res.pieces[slot]
    const alts = res.alternates[slot]
    if (worn && alts) {
      const wornReq = requests.find((r) => r.slug === worn.item.slug)
      res.alternates[slot] = [wornReq ?? { slug: worn.item.slug }, ...alts]
    }
  }
  return res
}

/** Rebuild a stored outfit, dropping products no longer in the wardrobe or no
 *  longer in the slot they were stored under. */
export function resolveOutfit(wardrobe: Wardrobe, profile: AvatarProfile, outfit: StoredOutfit): Partial<Record<Slot, ResolvedPiece>> {
  const out: Partial<Record<Slot, ResolvedPiece>> = {}
  for (const slot of SLOTS) {
    const piece = outfit[slot]
    if (!piece) continue
    const item = wardrobe[slot].find((i) => i.slug === piece.slug)
    if (item) out[slot] = { item, color: resolveColor(item, piece.colorName), size: resolveSize(item, profile, piece.size) }
  }
  return out
}

/** An avatar rebuilt from the four measurements a saved outfit keeps (used when a
 *  saved outfit is opened and there is no avatar on this device yet). */
export function profileFromMeasurements(m: { heightCm: number; chestCm: number; waistCm: number; hipCm: number }, skinTone: string): AvatarProfile {
  const height = Math.min(220, Math.max(120, Math.round(m.heightCm)))
  const p = manualProfile(height, 'regular', skinTone)
  return {
    ...p,
    chestCm: m.chestCm > 0 ? m.chestCm : p.chestCm,
    waistCm: m.waistCm > 0 ? m.waistCm : p.waistCm,
    hipCm: m.hipCm > 0 ? m.hipCm : p.hipCm,
    notes: ['Built from the measurements saved with this outfit — upload a photo for a closer match.'],
  }
}
