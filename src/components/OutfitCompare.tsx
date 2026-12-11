import { Link } from 'react-router-dom'
import { formatPrice } from '@/lib/money'
import type { Outfit } from '@/lib/api'
import { SLOT_LABEL } from '@/features/fitting-room/fit'
import type { Slot } from '@/features/fitting-room/types'
import { displayName, explainOutfit, itemPrice, resolveOutfit, SLOT_ORDER, totalPrice, type ResolvedItem } from '@/features/outfits/manage'

const GRADE_COLOR: Record<string, string> = { A: '#34d399', B: '#60a5fa', C: '#fbbf24', D: '#fb923c', F: '#f87171' }
const DIFF = 'var(--color-primary)'

/** Side-by-side view of two saved outfits: each slot, totals, scores and the fit
 *  engine's notes. Cells that differ between the two are outlined. */
export function OutfitCompare({ a, b, onClose }: { a: Outfit; b: Outfit; onClose: () => void }) {
  const sides = [a, b].map((o) => {
    const items = resolveOutfit(o)
    return { o, items, bySlot: new Map(items.map((r) => [r.item.slot, r])), explain: explainOutfit(o, items) }
  })
  const slots = SLOT_ORDER.filter((s) => sides.some((x) => x.bySlot.has(s)))
  const extra = [...new Set(sides.flatMap((x) => x.items.map((r) => r.item.slot)))].filter((s) => !SLOT_ORDER.includes(s as Slot))
  const totals = sides.map((x) => totalPrice(x.items))
  const better = (va: number, vb: number, i: number) => (va === vb ? false : i === 0 ? va > vb : vb > va)

  const cell = (r: ResolvedItem | undefined, differs: boolean, note?: string) => (
    <div
      className="min-w-0 border p-3"
      style={{ borderColor: differs ? DIFF : 'var(--color-border)', opacity: r && !r.available ? 0.6 : 1 }}
    >
      {!r ? (
        <p className="text-sm text-[var(--color-muted-foreground)]">— Not worn</p>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
          {r.product ? (
            <img src={r.product.image} alt="" loading="lazy" className="size-12 shrink-0 sm:size-14 bg-[var(--color-background)] object-cover" />
          ) : (
            <div className="size-12 shrink-0 sm:size-14 bg-[var(--color-background)]" aria-hidden="true" />
          )}
          <div className="min-w-0 text-sm">
            <p className="break-words font-medium">{r.available && r.product ? <Link to={`/product/${r.product.slug}`} className="hover:underline">{displayName(r)}</Link> : displayName(r)}</p>
            <p className="text-xs text-[var(--color-muted-foreground)]">{r.item.colorName} · Size {r.item.size}</p>
            {r.available ? (
              <p className="font-mono text-xs">{formatPrice(itemPrice(r) ?? 0)}</p>
            ) : (
              <p className="text-xs text-[var(--color-muted-foreground)]">{r.note}</p>
            )}
            {note && <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">{note}</p>}
          </div>
        </div>
      )}
      {differs && <span className="sr-only">(differs from the other outfit)</span>}
    </div>
  )

  return (
    <section aria-labelledby="compare-title" className="mt-8 border border-[var(--color-border)] bg-[var(--color-card)] p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="compare-title" className="font-heading text-2xl font-bold">Compare outfits</h2>
        <button type="button" className="btn-secondary" onClick={onClose}>Close comparison</button>
      </div>
      <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">
        Outlined cells differ between the two outfits; higher scores are shown in green. Notes come from the fit engine, on each outfit's saved measurements.
      </p>

      <div className="mt-5 grid grid-cols-2 gap-3">
        {sides.map(({ o, explain }, i) => {
          const other = sides[1 - i].o
          return (
            <div key={o.id} className="min-w-0">
              <h3 className="truncate font-heading text-lg font-bold">{o.name}</h3>
              <div className="mt-2 flex items-end gap-2">
                <span className="font-heading text-3xl font-black leading-none" style={{ color: GRADE_COLOR[o.scores.grade] }}>{o.scores.overall}</span>
                <span className="mb-0.5 grid size-6 place-items-center border-2 font-heading text-xs font-black" style={{ borderColor: GRADE_COLOR[o.scores.grade], color: GRADE_COLOR[o.scores.grade] }}>{o.scores.grade}</span>
                {better(a.scores.overall, b.scores.overall, i) && <span className="mb-1 text-xs" style={{ color: 'var(--color-success)' }}>Higher score</span>}
              </div>
              <p className="mt-1 font-mono text-xs text-[var(--color-muted-foreground)]">
                Size est. <span style={{ color: o.scores.fit > other.scores.fit ? 'var(--color-success)' : undefined }}>{o.scores.fit}</span> · Look{' '}
                <span style={{ color: o.scores.look > other.scores.look ? 'var(--color-success)' : undefined }}>{o.scores.look}</span>
              </p>
              {explain && <p className="mt-2 text-xs leading-5 text-[var(--color-muted-foreground)]">{explain.verdictLine}</p>}
              {explain?.paletteNote && <p className="mt-1 text-xs leading-5 text-[var(--color-muted-foreground)]">Colours: {explain.paletteNote}</p>}
              {explain && explain.missing.length > 0 && (
                <p className="mt-1 text-xs text-[var(--color-muted-foreground)]">Missing: {explain.missing.map((s) => SLOT_LABEL[s]).join(', ')}</p>
              )}
            </div>
          )
        })}
      </div>

      <div className="mt-5 grid gap-4">
        {[...slots, ...extra].map((slot) => {
          const [ra, rb] = sides.map((x) => x.bySlot.get(slot))
          const differs =
            !ra || !rb || ra.item.productSlug !== rb.item.productSlug || ra.item.colorName !== rb.item.colorName || ra.item.size !== rb.item.size
          const notes = sides.map((x) => x.explain?.pieces.find((p) => p.slot === slot)?.note)
          return (
            <div key={slot}>
              <p className="font-mono text-xs uppercase tracking-wider text-[var(--color-muted-foreground)]">{SLOT_LABEL[slot as Slot] ?? slot}</p>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {cell(ra, differs, notes[0])}
                {cell(rb, differs, notes[1])}
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[var(--color-border)] pt-4 text-sm">
        {sides.map(({ o, items }, i) => (
          <div key={o.id} className="min-w-0">
            <p className="font-mono" style={{ color: totals[0] !== totals[1] ? DIFF : undefined }}>
              Total {formatPrice(totals[i])}
            </p>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              {items.filter((r) => r.available).length} item{items.filter((r) => r.available).length === 1 ? '' : 's'} available
              {items.some((r) => !r.available) ? ` · ${items.filter((r) => !r.available).length} unavailable` : ''}
            </p>
            <p className="mt-1 font-mono text-xs text-[var(--color-muted-foreground)]">
              {o.measurements.heightCm} cm · chest {o.measurements.chestCm} · waist {o.measurements.waistCm} · hips {o.measurements.hipCm}
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}
