// Fitting Room — the plain-language breakdown behind the outfit grade.
// assessOutfit (fit.ts) produces the numbers; this module explains them in
// labelled parts, using only facts we actually have: riding styles and colour
// names from the catalogue, and the avatar's GENERIC size estimate. We have no
// manufacturer size charts, so sizing is always labelled as an estimate.
import { paletteHarmony } from './fit'
import { cap, colorTokens, GENERIC_STYLE, listSlots, specificStyles, type Pick } from './recommend'
import type { OutfitAssessment, Slot } from './types'

export type Tone = 'good' | 'ok' | 'weak' | 'na'
export type ExplainPart = { key: string; title: string; tone: Tone; text: string; detail?: string[] }
export type Explanation = { parts: ExplainPart[] }

const STYLE_ORDER = ['Touring', 'Adventure', 'Sport', 'Highway', 'Track', 'Off-road']
const lc = (s: string) => s.toLowerCase()
const verb = (slots: Slot[], one: string, many: string) => (slots.length === 1 && !['gloves', 'pants', 'boots'].includes(slots[0]) ? one : many)

function styleReason(pieces: Partial<Record<Slot, Pick>>, slots: Slot[]): { tone: Tone; text: string } {
  if (slots.length < 2) return { tone: 'na', text: 'Add a second piece to compare riding styles.' }
  const bySlot = new Map(slots.map((s) => [s, specificStyles(pieces[s]!.item)] as const))
  const all = [...new Set(slots.flatMap((s) => bySlot.get(s)!))].sort((a, b) => STYLE_ORDER.indexOf(a) - STYLE_ORDER.indexOf(b))
  let top = ''
  let covered: Slot[] = []
  for (const st of all) {
    const has = slots.filter((s) => bySlot.get(s)!.includes(st))
    if (has.length > covered.length) { top = st; covered = has }
  }
  if (covered.length === slots.length) return { tone: 'good', text: `Every piece is rated for ${top} riding.` }
  if (covered.length >= 2) {
    const others = slots.filter((s) => !covered.includes(s))
    // Group the other pieces by their styles: "jacket and trousers are Adventure".
    const groups = new Map<string, Slot[]>()
    for (const s of others) {
      const st = bySlot.get(s)!
      const key = st.length ? st.join('/') : 'urban only'
      groups.set(key, [...(groups.get(key) ?? []), s])
    }
    const otherText = [...groups.entries()].map(([st, ss]) => `${listSlots(ss)} ${verb(ss, 'is', 'are')} ${st}`).join(', ')
    return {
      tone: covered.length * 2 >= slots.length ? 'ok' : 'weak',
      text: `${cap(listSlots(covered))} share ${top}; ${otherText}.`,
    }
  }
  return { tone: 'weak', text: `No shared riding style beyond ${lc(GENERIC_STYLE)} — the pieces are rated for different riding.` }
}

function colourReason(pieces: Partial<Record<Slot, Pick>>, slots: Slot[]): { tone: Tone; text: string; note: string } {
  const palette = paletteHarmony(slots.map((s) => pieces[s]!.color.hex))
  const tone: Tone = slots.length < 2 ? 'na' : palette.score >= 0.86 ? 'good' : palette.score >= 0.72 ? 'ok' : 'weak'
  if (slots.length < 2) return { tone, text: 'One piece — nothing to coordinate yet.', note: palette.note }
  const byToken = new Map<string, Slot[]>()
  for (const s of slots) for (const t of colorTokens(pieces[s]!.color.name)) byToken.set(t, [...(byToken.get(t) ?? []), s])
  const shared = [...byToken.entries()].filter(([, ss]) => ss.length >= 2).sort((a, b) => b[1].length - a[1].length)
  if (!shared.length) return { tone, text: 'No colour repeats between pieces.', note: palette.note }
  const [mainTok, mainSlots] = shared[0]
  const bits = [
    mainSlots.length === slots.length
      ? `${cap(lc(mainTok))} ties every piece together`
      : `${cap(lc(mainTok))} runs through ${listSlots(mainSlots)}`,
  ]
  for (const [tok, ss] of shared.slice(1, 3)) bits.push(`${lc(tok)} echoes between ${listSlots(ss)}`)
  return { tone, text: `${bits.join('; ')}.`, note: palette.note }
}

/** The labelled breakdown for the verdict card. `pieces` is what the avatar wears. */
export function explainOutfit(pieces: Partial<Record<Slot, Pick>>, a: OutfitAssessment): Explanation {
  const slots = (['helmet', 'jacket', 'back', 'gloves', 'pants', 'boots'] as Slot[]).filter((s) => pieces[s])
  const style = styleReason(pieces, slots)
  const colour = colourReason(pieces, slots)
  const offSize = a.pieces.filter((p) => p.verdict !== 'good')

  const parts: ExplainPart[] = [
    { key: 'style', title: 'Style compatibility', tone: style.tone, text: style.text },
    { key: 'colour', title: 'Colour coordination', tone: colour.tone, text: colour.text, detail: slots.length >= 2 ? [colour.note] : undefined },
    {
      key: 'complete',
      title: 'Outfit completeness',
      tone: a.missing.length === 0 ? 'good' : a.missing.length <= 1 ? 'ok' : 'weak',
      text: a.missing.length === 0
        ? 'Jacket, gloves, trousers and boots are all on.'
        : `Missing ${listSlots(a.missing)}.`,
    },
    {
      key: 'size',
      title: 'Estimated size suitability',
      tone: !a.pieces.length ? 'na' : offSize.length === 0 ? 'good' : offSize.length === 1 ? 'ok' : 'weak',
      text: !a.pieces.length
        ? 'Nothing worn yet.'
        : offSize.length === 0
          ? 'Every chosen size matches the estimate for your body.'
          : `${offSize.length} piece${offSize.length === 1 ? '' : 's'} off the estimate.`,
      detail: [
        ...offSize.map((p) => p.note),
        'Estimate only: from your height, chest and waist using generic size bands.',
      ],
    },
    {
      key: 'chart',
      title: 'Manufacturer size chart',
      tone: 'na',
      text: 'Not available — check the brand’s own chart or try the piece on before you buy.',
    },
  ]

  return { parts }
}
