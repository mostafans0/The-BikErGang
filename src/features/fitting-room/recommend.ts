// Fitting Room — outfit intelligence. A small, deterministic rules engine over
// the fitting-room wardrobe ONLY (curated products with a 3D model): it suggests
// products and colourways that go together, and builds whole outfits for the
// "Style it for me" actions. No model, no network: every pick can be explained
// by the rules below.
//
//   colour   palette harmony of the result (fit.ts paletteHarmony) + colour
//            names shared with the other pieces ("Black/Red" echoes "Black")
//   style    riding styles shared with the other pieces ("Urban commuting" is
//            on every product, so only the specific styles count)
//   brand    a small bonus for the same brand as the other pieces
//   rating   a small bonus for better-rated products
//   price    a hard cap in "Outfit within budget"
//   current  a small bonus for what is already worn, so actions change as
//            little as possible
//
// Explicit picks (slots the rider chose themselves) are passed in as `locked`
// and are never changed by the fill/match/budget actions.
import { getProduct } from '../../data/catalog'
import type { ColorOption, Wardrobe, WardrobeItem } from './catalog'
import { CORE_SLOTS, paletteHarmony, SLOT_LABEL } from './fit'
import type { Slot } from './types'

/** Slots the actions fill, in the order they are decided (the jacket sets the tone). */
export const FILL_ORDER: Slot[] = ['jacket', 'helmet', 'pants', 'boots', 'gloves', 'back']

export type Pick = { item: WardrobeItem; color: ColorOption }
export type Draft = Partial<Record<Slot, Pick>>

/** The result of an action: the slots to change and what to say about it. */
export type Plan = {
  picks: Partial<Record<Slot, Pick>>
  /** Slots that could not be served by the action, with the reason. */
  skipped: { slot: Slot; reason: string }[]
  message: string
  ok: boolean
}

// --- Product facts ------------------------------------------------------------
export type Meta = { price: number; rating: number; styles: string[]; brand: string }
const metaCache = new Map<string, Meta>()
export function metaOf(item: WardrobeItem): Meta {
  let m = metaCache.get(item.slug)
  if (!m) {
    const p = getProduct(item.slug)
    m = { price: p?.price ?? 0, rating: p?.rating ?? 0, styles: p?.ridingStyles ?? [], brand: item.brand }
    metaCache.set(item.slug, m)
  }
  return m
}

/** Every product is rated for urban commuting, so it says nothing about a match. */
export const GENERIC_STYLE = 'Urban commuting'
export const specificStyles = (item: WardrobeItem): string[] => metaOf(item).styles.filter((s) => s !== GENERIC_STYLE)
export const colorTokens = (name: string): string[] => name.split('/').map((s) => s.trim()).filter(Boolean)

/** Riding-style presets. Product data uses these exact style names. */
export const STYLE_PRESETS = {
  touring: { label: 'Touring', styles: ['Touring'] },
  adventure: { label: 'Adventure', styles: ['Adventure'] },
  urban: { label: 'Urban riding', styles: ['Urban commuting'] },
  sport: { label: 'Sport riding', styles: ['Sport', 'Track'] },
} as const
export type StylePreset = keyof typeof STYLE_PRESETS

// --- Scoring --------------------------------------------------------------------
type ScoreOpts = { current?: Pick; preferStyles?: readonly string[]; preferColor?: string }

const lc = (s: string) => s.toLowerCase()
export function listSlots(slots: Slot[]): string {
  const names = slots.map((s) => lc(SLOT_LABEL[s]))
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** How well `pick` goes with the `context` pieces (higher is better). */
export function scorePick(pick: Pick, context: Pick[], opts: ScoreOpts = {}): number {
  const meta = metaOf(pick.item)
  let score = 0
  if (context.length) {
    // Colour: harmony of the palette with this piece, plus shared colour names.
    score += 3 * paletteHarmony([...context.map((c) => c.color.hex), pick.color.hex]).score
    const mine = colorTokens(pick.color.name)
    const theirs = new Set(context.flatMap((c) => colorTokens(c.color.name)))
    score += 1.2 * (mine.filter((t) => theirs.has(t)).length / mine.length)
    // Style: share of the other pieces with a specific riding style in common.
    const styles = specificStyles(pick.item)
    const sharing = context.filter((c) => specificStyles(c.item).some((s) => styles.includes(s))).length
    score += 1.5 * (sharing / context.length)
    if (context.some((c) => c.item.brand === pick.item.brand)) score += 0.3
  }
  if (opts.preferStyles?.length && meta.styles.some((s) => opts.preferStyles!.includes(s))) score += 2
  if (opts.preferColor && pick.color.name === opts.preferColor) score += 2
  score += 0.5 * ((meta.rating - 3.5) / 1.5)
  if (opts.current && opts.current.item.slug === pick.item.slug) {
    score += opts.current.color.name === pick.color.name ? 0.6 : 0.3
  }
  return score
}

type Filter = (p: Pick) => boolean
const candidates = (wardrobe: Wardrobe, slot: Slot, filter?: Filter): Pick[] =>
  wardrobe[slot].flatMap((item) => item.colors.map((color) => ({ item, color }))).filter((p) => !filter || filter(p))

/** Ranked candidates for one slot (ties broken by name, so results are stable). */
export function rankFor(wardrobe: Wardrobe, slot: Slot, context: Pick[], opts: ScoreOpts = {}, filter?: Filter): { pick: Pick; score: number }[] {
  return candidates(wardrobe, slot, filter)
    .map((pick) => ({ pick, score: scorePick(pick, context, opts) }))
    .sort((a, b) => b.score - a.score || a.pick.item.name.localeCompare(b.pick.item.name) || a.pick.color.name.localeCompare(b.pick.color.name))
}

const same = (a?: Pick, b?: Pick) => !!a && !!b && a.item.slug === b.item.slug && a.color.name === b.color.name
const fillable = (wardrobe: Wardrobe) => FILL_ORDER.filter((s) => wardrobe[s].length > 0)
const ctxOf = (draft: Draft, except?: Slot) => (Object.keys(draft) as Slot[]).filter((s) => s !== except && draft[s]).map((s) => draft[s]!)

/** Greedy fill: decide `slots` in FILL_ORDER, each against everything decided so far. */
function fill(wardrobe: Wardrobe, base: Draft, slots: Slot[], current: Draft, opts: ScoreOpts = {}, filter?: Filter): { draft: Draft; missed: Slot[] } {
  const draft: Draft = { ...base }
  const missed: Slot[] = []
  for (const slot of FILL_ORDER.filter((s) => slots.includes(s))) {
    const best = rankFor(wardrobe, slot, ctxOf(draft, slot), { ...opts, current: current[slot] }, filter)[0]
    if (best) draft[slot] = best.pick
    else missed.push(slot)
  }
  return { draft, missed }
}

function diff(next: Draft, current: Draft, slots: Slot[]): Partial<Record<Slot, Pick>> {
  const out: Partial<Record<Slot, Pick>> = {}
  for (const s of slots) if (next[s] && !same(next[s], current[s])) out[s] = next[s]
  return out
}
const changedText = (picks: Partial<Record<Slot, Pick>>) => listSlots(FILL_ORDER.filter((s) => picks[s]))

// --- Actions --------------------------------------------------------------------

/** Fill ONLY the empty slots, to match what is already worn. */
export function completeOutfit(wardrobe: Wardrobe, current: Draft): Plan {
  const empty = fillable(wardrobe).filter((s) => !current[s])
  if (!empty.length) return { picks: {}, skipped: [], ok: true, message: 'Every slot already has gear — nothing to add.' }
  const { draft } = fill(wardrobe, current, empty, current)
  const picks = diff(draft, current, empty)
  return { picks, skipped: [], ok: true, message: `Added ${changedText(picks)} to match what you're wearing.` }
}

/** Fill or replace every slot except the anchor (and the locked ones) to match the anchor. */
export function matchTo(wardrobe: Wardrobe, current: Draft, anchor: Slot, locked: Slot[]): Plan {
  const a = current[anchor]
  if (!a) return { picks: {}, skipped: [], ok: false, message: `Put on a ${lc(SLOT_LABEL[anchor])} first.` }
  const slots = fillable(wardrobe).filter((s) => s !== anchor && !locked.includes(s))
  const base: Draft = { [anchor]: a }
  for (const s of locked) if (current[s]) base[s] = current[s]
  const { draft } = fill(wardrobe, base, slots, current)
  const picks = diff(draft, current, slots)
  const name = a.item.name
  if (!Object.keys(picks).length) return { picks, skipped: [], ok: true, message: `Everything already matches your ${name}.` }
  return { picks, skipped: [], ok: true, message: `Matched ${changedText(picks)} to your ${name} (${a.color.name}).` }
}

/** All slots in black: the pure Black colourway where a product has one, else Black/x. */
export function allBlack(wardrobe: Wardrobe, current: Draft): Plan {
  const slots = fillable(wardrobe)
  const { draft, missed } = fill(wardrobe, {}, slots, current, { preferColor: 'Black' }, (p) => colorTokens(p.color.name)[0] === 'Black')
  for (const s of missed) if (current[s]) draft[s] = current[s]
  const picks = diff(draft, current, slots)
  const skipped = missed.map((slot) => ({ slot, reason: `no black ${lc(SLOT_LABEL[slot])} in the fitting room` }))
  return { picks, skipped, ok: true, message: Object.keys(picks).length ? `Blacked out ${changedText(picks)}.` : 'Already all black.' }
}

/** Every slot from one brand: the jacket's brand, else the helmet's. */
export function sameBrand(wardrobe: Wardrobe, current: Draft): Plan {
  const anchor: Slot | null = current.jacket ? 'jacket' : current.helmet ? 'helmet' : null
  if (!anchor) return { picks: {}, skipped: [], ok: false, message: 'Put on a jacket or helmet first — its brand sets the outfit.' }
  const brand = current[anchor]!.item.brand
  const slots = fillable(wardrobe).filter((s) => s !== anchor)
  const { draft, missed } = fill(wardrobe, { [anchor]: current[anchor] }, slots, current, {}, (p) => p.item.brand === brand)
  const picks = diff(draft, current, slots)
  const skipped = missed.map((slot) => ({ slot, reason: `no ${brand} ${lc(SLOT_LABEL[slot])} in the fitting room` }))
  const message = Object.keys(picks).length ? `Switched ${changedText(picks)} to ${brand}.` : `No other ${brand} pieces to add.`
  return { picks, skipped, ok: true, message }
}

/** A riding-style preset: every slot rated for one of the preset's styles. */
export function styleOutfit(wardrobe: Wardrobe, current: Draft, preset: StylePreset): Plan {
  const { label, styles } = STYLE_PRESETS[preset]
  const slots = fillable(wardrobe)
  const ok = (p: Pick) => metaOf(p.item).styles.some((s) => (styles as readonly string[]).includes(s))
  const { draft, missed } = fill(wardrobe, {}, slots, current, { preferStyles: styles }, ok)
  for (const s of missed) if (current[s]) draft[s] = current[s]
  const picks = diff(draft, current, slots)
  const skipped = missed.map((slot) => ({ slot, reason: `no ${lc(SLOT_LABEL[slot])} rated for ${styles.join('/')} — left as is` }))
  return { picks, skipped, ok: true, message: Object.keys(picks).length ? `${label} outfit: changed ${changedText(picks)}.` : `Already a ${label.toLowerCase()} outfit.` }
}

/** Explicit randomiser — replaces every slot. `rand` is injectable for tests. */
export function randomOutfit(wardrobe: Wardrobe, current: Draft, rand: () => number = Math.random): Plan {
  const slots = fillable(wardrobe)
  const draft: Draft = {}
  for (const s of slots) {
    const list = candidates(wardrobe, s)
    draft[s] = list[Math.floor(rand() * list.length) % list.length]
  }
  const picks = diff(draft, current, slots)
  return { picks, skipped: [], ok: true, message: 'Random outfit — undo if it is too wild.' }
}

export const priceOf = (p?: Pick) => (p ? metaOf(p.item).price : 0)

/** Choose the core slots so the WHOLE outfit total fits the budget. Locked picks
 *  (and worn non-core pieces such as the helmet) are kept and counted; empty
 *  slots are filled first, and pieces already worn are kept when they fit. */
export function budgetOutfit(wardrobe: Wardrobe, current: Draft, locked: Slot[], budget: number): Plan {
  const core = CORE_SLOTS.filter((s) => wardrobe[s].length > 0)
  const free = core.filter((s) => !locked.includes(s))
  const fixed = (Object.keys(current) as Slot[]).filter((s) => current[s] && !free.includes(s))
  const fixedCost = fixed.reduce((sum, s) => sum + priceOf(current[s]), 0)
  const context = fixed.map((s) => current[s]!)
  const cheapest = (s: Slot) => Math.min(...wardrobe[s].map((i) => metaOf(i).price))
  const minTotal = fixedCost + free.reduce((sum, s) => sum + cheapest(s), 0)
  const money = (n: number) => `EGP ${Math.round(n).toLocaleString('en-US')}`

  if (minTotal > budget) {
    const why = fixedCost > budget
      ? `Your kept pieces alone cost ${money(fixedCost)}.`
      : `The cheapest complete outfit that keeps your picks is ${money(minTotal)}.`
    return { picks: {}, skipped: [], ok: false, message: `Can't make a complete outfit within ${money(budget)}. ${why}` }
  }

  // Per free slot: the best-matching options plus the cheapest ones, so a
  // valid combination is always among the candidates; then search them all.
  const TOP = 10
  const options = free.map((s) => {
    const ranked = rankFor(wardrobe, s, context, { current: current[s] })
    const bestPerItem: typeof ranked = []
    const seen = new Set<string>()
    for (const r of ranked) if (!seen.has(r.pick.item.slug)) { seen.add(r.pick.item.slug); bestPerItem.push(r) }
    const cheap = [...bestPerItem].sort((a, b) => priceOf(a.pick) - priceOf(b.pick)).slice(0, 4)
    const keep = bestPerItem.filter((r) => current[s] && r.pick.item.slug === current[s]!.item.slug)
    const pool = [...new Set([...bestPerItem.slice(0, TOP), ...cheap, ...keep])]
    return pool.map((r) => ({ ...r, score: r.score + (current[s] && same(r.pick, current[s]) ? 1.5 : 0) }))
  })

  let best: { picks: Pick[]; score: number } | null = null
  const chosen: Pick[] = []
  const walk = (i: number, cost: number, score: number) => {
    if (cost > budget) return
    if (i === free.length) {
      const palette = paletteHarmony([...context, ...chosen].map((p) => p.color.hex)).score * 4
      const total = score + palette
      if (!best || total > best.score) best = { picks: [...chosen], score: total }
      return
    }
    for (const o of options[i]) {
      chosen.push(o.pick)
      walk(i + 1, cost + priceOf(o.pick), score + o.score)
      chosen.pop()
    }
  }
  walk(0, fixedCost, 0)
  const found = best as { picks: Pick[]; score: number } | null
  if (!found) return { picks: {}, skipped: [], ok: false, message: `Can't make a complete outfit within ${money(budget)}. The cheapest is ${money(minTotal)}.` }
  const draft: Draft = {}
  free.forEach((s, i) => (draft[s] = found.picks[i]))
  const picks = diff(draft, current, free)
  const total = fixedCost + found.picks.reduce((sum, p) => sum + priceOf(p), 0)
  const message = Object.keys(picks).length
    ? `Outfit total ${money(total)} (budget ${money(budget)}) — changed ${changedText(picks)}.`
    : `Your outfit already fits the budget: ${money(total)}.`
  return { picks, skipped: [], ok: true, message }
}

// --- "Goes well with" ---------------------------------------------------------
export type Suggestion = { slot: Slot; pick: Pick; price: number; reason: string }

/** Why `pick` goes with `anchor`, in plain words. */
export function reasonFor(pick: Pick, anchor: Pick): string {
  const shared = specificStyles(pick.item).filter((s) => specificStyles(anchor.item).includes(s))
  const tokens = colorTokens(pick.color.name).filter((t) => colorTokens(anchor.color.name).includes(t))
  const parts: string[] = []
  if (tokens.length) parts.push(`${tokens.map(lc).join(' + ')} echoes it`)
  if (shared.length) parts.push(`both ${shared[0]}`)
  if (pick.item.brand === anchor.item.brand) parts.push(`same brand`)
  if (!parts.length) parts.push(paletteHarmony([anchor.color.hex, pick.color.hex]).note.replace(/\.$/, '').toLowerCase())
  return parts.join(' · ')
}

/** Up to `n` products for OTHER slots that go well with the piece in `focus`
 *  (empty slots first, then the best match; never what is already worn). */
export function goesWellWith(wardrobe: Wardrobe, current: Draft, focus: Slot, n = 3): Suggestion[] {
  const anchor = current[focus]
  if (!anchor) return []
  const out: (Suggestion & { score: number; empty: boolean })[] = []
  for (const slot of fillable(wardrobe)) {
    if (slot === focus) continue
    const best = rankFor(wardrobe, slot, [anchor]).find((r) => r.pick.item.slug !== current[slot]?.item.slug)
    if (best) out.push({ slot, pick: best.pick, price: priceOf(best.pick), reason: reasonFor(best.pick, anchor), score: best.score, empty: !current[slot] })
  }
  return out
    .sort((a, b) => Number(b.empty) - Number(a.empty) || b.score - a.score)
    .slice(0, n)
    .map(({ slot, pick, price, reason }) => ({ slot, pick, price, reason }))
}

// --- Discovery filters for the slot pickers -------------------------------------
export type GearFilter = { q: string; brand: string; color: string; maxPrice: number | null; inCart: boolean; wishlist: boolean }
export const EMPTY_FILTER: GearFilter = { q: '', brand: '', color: '', maxPrice: null, inCart: false, wishlist: false }
export const filterActive = (f: GearFilter) => !!(f.q.trim() || f.brand || f.color || f.maxPrice || f.inCart || f.wishlist)

export function matchesFilter(item: WardrobeItem, f: GearFilter, ctx: { cart: Set<string>; wishlist: Set<string> }): boolean {
  const q = f.q.trim().toLowerCase()
  if (q && !`${item.name} ${item.brand}`.toLowerCase().includes(q)) return false
  if (f.brand && item.brand !== f.brand) return false
  if (f.color && !item.colors.some((c) => colorTokens(c.name).includes(f.color))) return false
  if (f.maxPrice && metaOf(item).price > f.maxPrice) return false
  if (f.inCart && !ctx.cart.has(item.slug)) return false
  if (f.wishlist && !ctx.wishlist.has(item.slug)) return false
  return true
}
