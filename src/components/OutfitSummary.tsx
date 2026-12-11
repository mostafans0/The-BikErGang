import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getProduct } from '@/data/catalog'
import { SLOT_LABEL } from '@/features/fitting-room/fit'
import type { Slot } from '@/features/fitting-room/types'
import { describeAdd, describeAddMany } from '@/features/shop/cart'
import { formatPrice } from '@/lib/money'
import { useStore } from '@/store'
import { useToast } from '@/components/Toast'

export type SummaryRow = { slot: Slot; slug: string; name: string; image: string; colorName: string; size: string }

// The outfit on the avatar, as a shopping list. Trying on never touches the cart;
// "Remove from outfit" only takes the piece off the avatar. On large screens it is
// a sidebar card; below `lg` it is a collapsible bar placed under the stage, so it
// never covers the avatar.
export function OutfitSummary({ rows, onRemove }: { rows: SummaryRow[]; onRemove: (slot: Slot) => void }) {
  const { addToCart, addManyToCart, cartMatch, isWishlisted, toggleWishlist } = useStore()
  const notify = useToast()
  // Excluded pieces, by slot+slug (so swapping the product re-includes the slot).
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set())
  const [open, setOpen] = useState(false)

  const priced = rows.map((r) => ({ ...r, price: getProduct(r.slug)?.price ?? 0, id: `${r.slot}:${r.slug}` }))
  const included = priced.filter((r) => !excluded.has(r.id))
  const total = included.reduce((sum, r) => sum + r.price, 0)

  const toggle = (id: string) =>
    setExcluded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const addOne = (r: SummaryRow) => {
    const res = addToCart({ slug: r.slug, color: r.colorName, size: r.size, addedFrom: 'fitting-room' })
    notify({
      tone: res.status === 'invalid' ? 'error' : 'success',
      message: describeAdd(res, r.name),
      action: res.status === 'invalid' ? undefined : { label: 'View cart', to: '/cart' },
    })
  }
  const addOutfit = () => {
    if (included.length === 0) {
      notify({ tone: 'error', message: 'Tick at least one item to add.' })
      return
    }
    const res = addManyToCart(included.map((r) => ({ slug: r.slug, color: r.colorName, size: r.size, addedFrom: 'fitting-room' })))
    notify({
      tone: res.added.length ? 'success' : 'info',
      message: describeAddMany(res),
      action: { label: 'View cart', to: '/cart' },
    })
  }

  const list = (
    <ul className="flex flex-col divide-y divide-border">
      {priced.map((r) => {
        const match = cartMatch(r.slug, r.colorName, r.size)
        const on = !excluded.has(r.id)
        return (
          <li key={r.id} className="flex gap-3 py-3">
            <input
              type="checkbox"
              checked={on}
              onChange={() => toggle(r.id)}
              aria-label={`Include ${r.name} in the outfit total`}
              className="mt-1 size-4 shrink-0 accent-[var(--color-primary)]"
            />
            <Link to={`/product/${r.slug}`} className="shrink-0" tabIndex={-1} aria-hidden>
              <img src={r.image} alt="" className="size-12 border border-border object-cover" loading="lazy" />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{SLOT_LABEL[r.slot]}</p>
              <p className="truncate text-sm font-medium" title={r.name}>
                {r.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {r.colorName} · Size {r.size} · <span className="font-mono text-foreground">{formatPrice(r.price)}</span>
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px] uppercase tracking-wider">
                <span className="border border-border px-1.5 py-0.5 text-muted-foreground">Wearing</span>
                {match === 'exact' && (
                  <span className="border px-1.5 py-0.5" style={{ borderColor: 'var(--color-success)', color: 'var(--color-success)' }}>
                    In cart
                  </span>
                )}
                {match === 'other' && (
                  <span className="border border-border px-1.5 py-0.5 text-muted-foreground">In cart (other size/colour)</span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                <button type="button" onClick={() => addOne(r)} className="font-bold text-primary hover:underline">
                  {match === 'exact' ? 'Add another' : 'Add to cart'}
                </button>
                <Link to={`/product/${r.slug}`} className="text-muted-foreground hover:text-foreground">
                  View product
                </Link>
                <button
                  type="button"
                  onClick={() => toggleWishlist(r.slug)}
                  aria-pressed={isWishlisted(r.slug)}
                  aria-label={`${isWishlisted(r.slug) ? 'Remove' : 'Save'} ${r.name} ${isWishlisted(r.slug) ? 'from' : 'to'} wishlist`}
                  className={isWishlisted(r.slug) ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}
                >
                  <span aria-hidden>{isWishlisted(r.slug) ? '♥' : '♡'}</span> Wishlist
                </button>
                <button type="button" onClick={() => onRemove(r.slot)} className="text-muted-foreground hover:text-foreground">
                  Remove from outfit
                </button>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )

  const footer = (
    <div className="mt-3 border-t border-border pt-3">
      <div className="flex items-baseline justify-between text-sm">
        <span>
          Total{included.length !== priced.length ? ` (${included.length} of ${priced.length})` : ''}
        </span>
        <span className="font-mono font-bold">{formatPrice(total)}</span>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={addOutfit} className="btn-primary flex-1">
          Add outfit to cart
        </button>
        <Link to="/cart" className="btn-secondary">
          Go to cart
        </Link>
      </div>
      <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
        Trying on never adds to your cart. Items already in your cart in the same colour and size are skipped.
      </p>
    </div>
  )

  const empty = <p className="mt-2 text-sm text-muted-foreground">Nothing on the avatar yet — pick gear below.</p>

  return (
    <>
      {/* Desktop: sidebar card */}
      <div className="hidden border border-border bg-card p-5 lg:block">
        <h2 className="font-heading text-lg font-bold">Your outfit</h2>
        {rows.length === 0 ? (
          empty
        ) : (
          <>
            {list}
            {footer}
          </>
        )}
      </div>

      {/* Mobile / tablet: collapsible bar directly under the stage */}
      <div className="border border-border bg-card lg:hidden">
        <div className="flex items-center gap-3 p-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="outfit-summary-rows"
            className="flex min-h-11 flex-1 items-center gap-2 text-left text-sm"
          >
            <span aria-hidden className="font-mono text-xs text-muted-foreground">{open ? '▾' : '▸'}</span>
            <span>
              {rows.length} item{rows.length === 1 ? '' : 's'} · <span className="font-mono">{formatPrice(total)}</span>
            </span>
          </button>
          {rows.length > 0 && (
            <button type="button" onClick={addOutfit} className="btn-primary h-10 px-4">
              Add outfit
            </button>
          )}
        </div>
        {open && (
          <div id="outfit-summary-rows" className="border-t border-border px-3 pb-3">
            {rows.length === 0 ? (
              empty
            ) : (
              <>
                {list}
                {footer}
              </>
            )}
          </div>
        )}
      </div>
    </>
  )
}
