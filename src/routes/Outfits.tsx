import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/auth'
import { EmptyState } from '@/components/EmptyState'
import { OutfitCompare } from '@/components/OutfitCompare'
import { Spinner } from '@/components/Spinner'
import { useToast } from '@/components/Toast'
import { copyText, lookShareUrl } from '@/features/fitting-room/share'
import {
  cartInput,
  colorOptions,
  copyName,
  displayName,
  itemPrice,
  resolveItem,
  resolveOutfit,
  sharePieces,
  sizeOptions,
  toItems,
  totalPrice,
  type ResolvedItem,
} from '@/features/outfits/manage'
import { describeAddMany, type CartLineInput } from '@/features/shop/cart'
import { outfitUrl } from '@/features/shop/tryOn'
import { api, ApiError, type Outfit } from '@/lib/api'
import { formatPrice } from '@/lib/money'
import { useStore } from '@/store'

const GRADE_COLOR: Record<string, string> = { A: '#34d399', B: '#60a5fa', C: '#fbbf24', D: '#fb923c', F: '#f87171' }
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// Saved Fitting Room outfits: retrieved from the account, and managed here —
// rename, change an item's colour or size, remove an item (the server re-checks
// every item against the catalogue and re-scores), duplicate, share, compare two,
// add to the cart, or delete. Items whose product has since left the catalogue
// or the fitting room are shown greyed and left out of cart / try-on actions.
export default function Outfits() {
  const { user, sessionEnded } = useAuth()
  const [outfits, setOutfits] = useState<Outfit[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)
  const [picked, setPicked] = useState<Record<string, string[]>>({}) // outfit id → slots ticked for the cart
  const [compareIds, setCompareIds] = useState<string[]>([])
  const [shareFallback, setShareFallback] = useState<{ id: string; url: string } | null>(null)
  const { addManyToCart } = useStore()
  const notify = useToast()

  const fail = useCallback(
    (e: unknown, fallback: string): string => {
      if (e instanceof ApiError) {
        if (e.status === 401) sessionEnded()
        return Object.values(e.fields)[0] ?? e.message
      }
      return fallback
    },
    [sessionEnded],
  )

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const r = await api.get<{ outfits: Outfit[] }>('/api/outfits')
      setOutfits(Array.isArray(r.outfits) ? r.outfits : [])
    } catch (e) {
      setLoadError(fail(e, 'Could not load your outfits.'))
    }
  }, [fail])

  useEffect(() => {
    if (user) void load()
    else setOutfits(null)
  }, [user, load])

  // ---- cart ------------------------------------------------------------------
  // Bulk adds go through addManyToCart: a variant already in the cart is skipped
  // (never doubled), and unavailable items are reported, not added.
  const addToCart = (o: Outfit, list: ResolvedItem[], label = o.name) => {
    const inputs = list.map(cartInput).filter((x): x is CartLineInput => x !== null)
    const unavailable = list.filter((r) => !r.available).length
    const r = addManyToCart(inputs)
    notify({
      tone: r.added.length ? 'success' : unavailable || r.invalid.length ? 'error' : 'info',
      message: `${label}: ${describeAddMany(r, unavailable)}`,
      action: { label: 'View cart', to: '/cart' },
    })
  }
  const togglePick = (id: string, slot: string, on: boolean) =>
    setPicked((p) => {
      const cur = p[id] ?? []
      return { ...p, [id]: on ? [...new Set([...cur, slot])] : cur.filter((s) => s !== slot) }
    })

  // ---- server changes ----------------------------------------------------------
  /** Apply a change, then replace that outfit with the server's updated version. */
  const change = async (id: string, body: unknown, fallback: string, success?: string) => {
    setBusy(true)
    setRowError(null)
    try {
      const r = await api.patch<{ outfit: Outfit }>(`/api/outfits/${encodeURIComponent(id)}`, body)
      setOutfits((list) => list?.map((o) => (o.id === id ? r.outfit : o)) ?? null)
      if (success) notify({ message: success, tone: 'success' })
      return true
    } catch (e) {
      setRowError({ id, message: fail(e, fallback) })
      return false
    } finally {
      setBusy(false)
    }
  }

  /** Save a new item list. Unavailable items cannot be saved again (the server
   *  rejects them), so they drop out — after the rider confirms. */
  const saveItems = async (o: Outfit, next: ResolvedItem[], fallback: string, success: string, ask?: string) => {
    const keep = next.filter((r) => r.available)
    const dropped = next.filter((r) => !r.available)
    if (!keep.length) {
      setRowError({ id: o.id, message: 'An outfit needs at least one available item — delete the outfit instead.' })
      return false
    }
    const questions = [ask, dropped.length ? `This also removes ${plural(dropped.length, 'unavailable item')} (${dropped.map(displayName).join(', ')}), which can no longer be saved.` : '']
      .filter(Boolean)
      .join('\n\n')
    if (questions && !window.confirm(questions)) return false
    return change(o.id, { items: toItems(keep) }, fallback, success)
  }

  const setVariant = (o: Outfit, items: ResolvedItem[], target: ResolvedItem, patch: { colorName?: string; size?: string }) =>
    void saveItems(
      o,
      items.map((r) => (r === target ? resolveItem({ ...r.item, ...patch }) : r)),
      patch.size ? 'Could not change the size.' : 'Could not change the colour.',
      `${displayName(target)}: ${patch.size ? `size ${patch.size}` : patch.colorName} saved.`,
    )

  const removeItem = (o: Outfit, items: ResolvedItem[], target: ResolvedItem) =>
    void saveItems(o, items.filter((r) => r !== target), 'Could not remove the item.', `Removed ${displayName(target)} from “${o.name}”.`, `Remove ${displayName(target)} from “${o.name}”?`).then((ok) => {
      if (ok) setPicked((p) => ({ ...p, [o.id]: (p[o.id] ?? []).filter((s) => s !== target.item.slot) }))
    })

  const duplicate = async (o: Outfit, items: ResolvedItem[]) => {
    const keep = items.filter((r) => r.available)
    if (!keep.length) return setRowError({ id: o.id, message: 'None of this outfit’s items are available any more, so it cannot be copied.' })
    const name = copyName(o.name, (outfits ?? []).map((x) => x.name))
    setBusy(true)
    setRowError(null)
    try {
      const r = await api.post<{ outfit: Outfit }>('/api/outfits', { name, measurements: o.measurements, items: toItems(keep) })
      setOutfits((list) => [r.outfit, ...(list ?? [])])
      const left = items.length - keep.length
      notify({ message: `Created “${r.outfit.name}”${left ? ` (${plural(left, 'unavailable item')} left out)` : ''}.`, tone: 'success' })
    } catch (e) {
      setRowError({ id: o.id, message: fail(e, 'Could not duplicate the outfit.') })
    } finally {
      setBusy(false)
    }
  }

  const share = async (o: Outfit, items: ResolvedItem[]) => {
    setShareFallback(null)
    const pieces = sharePieces(items)
    if (!pieces.length) return setRowError({ id: o.id, message: 'None of this outfit’s items are available any more, so there is nothing to share.' })
    const url = lookShareUrl(pieces)
    if (await copyText(url)) notify({ message: 'Share link copied — it holds only products, colours and sizes.', tone: 'success' })
    else setShareFallback({ id: o.id, url })
  }

  const remove = async (o: Outfit) => {
    if (!window.confirm(`Delete “${o.name}”? This cannot be undone.`)) return
    setBusy(true)
    setRowError(null)
    try {
      await api.del(`/api/outfits/${encodeURIComponent(o.id)}`)
      setOutfits((list) => list?.filter((x) => x.id !== o.id) ?? null)
      setCompareIds((ids) => ids.filter((x) => x !== o.id))
      notify({ message: `Deleted “${o.name}”.`, tone: 'info' })
    } catch (e) {
      setRowError({ id: o.id, message: fail(e, 'Could not delete the outfit.') })
    } finally {
      setBusy(false)
    }
  }

  // Compare holds at most two; ticking a third replaces the oldest pick.
  const toggleCompare = (id: string, on: boolean) =>
    setCompareIds((ids) => (on ? [...ids.filter((x) => x !== id), id].slice(-2) : ids.filter((x) => x !== id)))

  const header = (
    <>
      <p className="eyebrow">Fitting Room</p>
      <h1 className="section-title mt-3">My outfits.</h1>
    </>
  )

  if (user === undefined) return <Spinner label="Checking your session…" />
  if (!user) {
    return (
      <div className="mx-auto max-w-5xl px-5 py-12 lg:px-8">
        {header}
        <div className="mt-8">
          <EmptyState title="Sign in to see your outfits" description="Outfits you save in the Fitting Room are kept on your account." actionLabel="Sign in or create an account" actionHref="/account?next=/outfits" />
        </div>
      </div>
    )
  }

  const comparing = compareIds.map((id) => outfits?.find((o) => o.id === id)).filter((o): o is Outfit => !!o)

  return (
    <div className="mx-auto max-w-5xl px-5 py-12 lg:px-8">
      {header}
      <p className="mt-4 max-w-2xl text-[var(--color-muted-foreground)]">
        Outfits saved from the Fitting Room. Change a colour or size and the fit score is worked out again for your
        measurements. Tick “Compare” on two outfits to see them side by side.
      </p>

      {comparing.length === 2 && <OutfitCompare a={comparing[0]} b={comparing[1]} onClose={() => setCompareIds([])} />}
      {comparing.length === 1 && (
        <p role="status" className="mt-6 text-sm text-[var(--color-muted-foreground)]">
          Comparing “{comparing[0].name}” — tick Compare on one more outfit.
        </p>
      )}

      {loadError ? (
        <div className="mt-8">
          <EmptyState tone="error" title="Could not load your outfits" description={loadError} />
          <button type="button" className="btn-secondary mt-4" onClick={() => void load()}>Try again</button>
        </div>
      ) : outfits === null ? (
        <Spinner label="Loading your outfits…" />
      ) : outfits.length === 0 ? (
        <div className="mt-8">
          <EmptyState title="No saved outfits yet" description="Build an avatar in the Fitting Room, dress it, and save the outfit." actionLabel="Open the Fitting Room" actionHref="/fitting-room" />
        </div>
      ) : (
        <ul className="mt-8 grid gap-5">
          {outfits.map((o) => {
            const items = resolveOutfit(o)
            const available = items.filter((r) => r.available)
            const staleCount = items.length - available.length
            const pickedSlots = picked[o.id] ?? []
            const pickedItems = available.filter((r) => pickedSlots.includes(r.item.slot))
            const grade = GRADE_COLOR[o.scores?.grade] ?? 'var(--color-foreground)'
            return (
              <li key={o.id} className="border border-[var(--color-border)] bg-[var(--color-card)] p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    {renaming?.id === o.id ? (
                      <form
                        className="flex flex-wrap gap-2"
                        onSubmit={async (ev) => {
                          ev.preventDefault()
                          if (!renaming.name.trim()) return setRowError({ id: o.id, message: 'Name is required.' })
                          if (await change(o.id, { name: renaming.name.trim() }, 'Could not rename the outfit.', 'Outfit renamed.')) setRenaming(null)
                        }}
                      >
                        <label htmlFor={`name-${o.id}`} className="sr-only">Outfit name</label>
                        <input
                          id={`name-${o.id}`}
                          value={renaming.name}
                          maxLength={60}
                          autoFocus
                          aria-invalid={rowError?.id === o.id ? true : undefined}
                          aria-describedby={rowError?.id === o.id ? `error-${o.id}` : undefined}
                          onChange={(e) => { setRenaming({ id: o.id, name: e.target.value }); setRowError(null) }}
                          className="field !mt-0 w-64 max-w-full"
                        />
                        <button type="submit" className="btn-primary" disabled={busy}>Save name</button>
                        <button type="button" className="btn-secondary" onClick={() => { setRenaming(null); setRowError(null) }}>Cancel</button>
                      </form>
                    ) : (
                      <h2 className="break-words font-heading text-2xl font-bold">{o.name}</h2>
                    )}
                    <p className="mt-1 font-mono text-xs text-[var(--color-muted-foreground)]">
                      {o.measurements.heightCm} cm · chest {o.measurements.chestCm} · waist {o.measurements.waistCm} · hips {o.measurements.hipCm}
                    </p>
                    <label className="mt-2 inline-flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={compareIds.includes(o.id)} onChange={(e) => toggleCompare(o.id, e.target.checked)} className="size-4 accent-[var(--color-primary)]" />
                      Compare
                    </label>
                  </div>
                  <div className="text-right">
                    <div className="flex items-end justify-end gap-2">
                      <span className="font-heading text-4xl font-black leading-none" style={{ color: grade }}>{o.scores.overall}</span>
                      <span className="mb-0.5 grid size-7 place-items-center border-2 font-heading text-sm font-black" style={{ borderColor: grade, color: grade }}>{o.scores.grade}</span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-[var(--color-muted-foreground)]">Size est. {o.scores.fit} · Look {o.scores.look}</p>
                    <p className="mt-1 font-mono text-xs">{formatPrice(totalPrice(items))}</p>
                  </div>
                </div>

                {staleCount > 0 && (
                  <p className="mt-4 border-l-2 border-[var(--color-border)] pl-3 text-xs text-[var(--color-muted-foreground)]">
                    {plural(staleCount, 'item')} in this outfit {staleCount === 1 ? 'is' : 'are'} no longer available. {staleCount === 1 ? 'It is' : 'They are'} left out of
                    the cart, the fitting room and share links. Editing this outfit asks to remove {staleCount === 1 ? 'it' : 'them'}, since {staleCount === 1 ? 'it' : 'they'} can no longer be saved.
                  </p>
                )}

                <ul className="mt-4 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
                  {items.map((r) => {
                    const name = displayName(r)
                    const key = `${o.id}-${r.item.slot}`
                    const sizes = sizeOptions(r)
                    const colors = colorOptions(r)
                    return (
                      <li key={key} className={`flex flex-wrap items-center gap-3 py-3 text-sm ${r.available ? '' : 'opacity-60'}`}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${name} for the cart`}
                          disabled={!r.available}
                          checked={r.available && pickedSlots.includes(r.item.slot)}
                          onChange={(e) => togglePick(o.id, r.item.slot, e.target.checked)}
                          className="size-4 shrink-0 accent-[var(--color-primary)]"
                        />
                        {r.product ? (
                          <img src={r.product.image} alt="" loading="lazy" className="size-12 shrink-0 bg-[var(--color-background)] object-cover" />
                        ) : (
                          <div className="size-12 shrink-0 bg-[var(--color-background)]" aria-hidden="true" />
                        )}
                        <div className="min-w-0 flex-1 basis-40">
                          <span className="font-mono text-xs uppercase tracking-wider text-[var(--color-muted-foreground)]">{r.slotLabel}</span>
                          <p className="break-words">
                            {r.available && r.product ? <Link to={`/product/${r.product.slug}`} className="hover:underline">{name}</Link> : name}
                            {!r.available && <span className="text-[var(--color-muted-foreground)]"> · {r.item.colorName} · {r.item.size}</span>}
                          </p>
                          {r.available ? (
                            <p className="font-mono text-xs text-[var(--color-muted-foreground)]">{formatPrice(itemPrice(r) ?? 0)}</p>
                          ) : (
                            <p className="text-xs text-[var(--color-muted-foreground)]">{r.note}</p>
                          )}
                        </div>
                        {r.available && (
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-1.5 text-xs text-[var(--color-muted-foreground)]">
                              Colour
                              <select
                                value={r.item.colorName}
                                disabled={busy}
                                onChange={(e) => setVariant(o, items, r, { colorName: e.target.value })}
                                className="border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 text-sm text-[var(--color-foreground)]"
                              >
                                {(colors.includes(r.item.colorName) ? colors : [r.item.colorName, ...colors]).map((c) => <option key={c} value={c}>{c}</option>)}
                              </select>
                            </label>
                            <label className="flex items-center gap-1.5 text-xs text-[var(--color-muted-foreground)]">
                              Size
                              <select
                                value={r.item.size}
                                disabled={busy}
                                onChange={(e) => setVariant(o, items, r, { size: e.target.value })}
                                className="border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 text-sm text-[var(--color-foreground)]"
                              >
                                {(sizes.includes(r.item.size) ? sizes : [r.item.size, ...sizes]).map((s) => <option key={s} value={s}>{s}</option>)}
                              </select>
                            </label>
                          </div>
                        )}
                        <div className="flex gap-2">
                          {r.available && (
                            <button type="button" className="btn-secondary !min-h-9 px-3 text-xs" onClick={() => addToCart(o, [r], name)} aria-label={`Add ${name} to cart`}>
                              Add to cart
                            </button>
                          )}
                          <button type="button" className="btn-secondary !min-h-9 px-3 text-xs" disabled={busy} onClick={() => removeItem(o, items, r)} aria-label={`Remove ${name} from this outfit`}>
                            Remove
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>

                <div className="mt-4 flex flex-wrap gap-3">
                  {available.length ? (
                    <Link to={outfitUrl(o.id)} className="btn-primary">Open in fitting room</Link>
                  ) : (
                    <button type="button" className="btn-primary" disabled>Open in fitting room</button>
                  )}
                  <button type="button" className="btn-secondary" disabled={!available.length} onClick={() => addToCart(o, items)}>Add outfit to cart</button>
                  <button type="button" className="btn-secondary" disabled={!pickedItems.length} onClick={() => addToCart(o, pickedItems)}>
                    Add selected to cart{pickedItems.length ? ` (${pickedItems.length})` : ''}
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-3">
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setRenaming({ id: o.id, name: o.name }); setRowError(null) }}>Rename</button>
                  <button type="button" className="btn-secondary" disabled={busy || !available.length} onClick={() => void duplicate(o, items)}>Duplicate</button>
                  <button type="button" className="btn-secondary" disabled={!available.length} onClick={() => void share(o, items)}>Copy share link</button>
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => void remove(o)}>Delete</button>
                </div>
                {staleCount > 0 && available.length > 0 && (
                  <p className="mt-2 text-xs text-[var(--color-muted-foreground)]">The fitting room, cart and share link use the {plural(available.length, 'available item')} only.</p>
                )}
                {shareFallback?.id === o.id && (
                  <label className="mt-3 block text-xs text-[var(--color-muted-foreground)]">
                    Copying isn't available here — copy the link yourself (products, colours and sizes only):
                    <input readOnly value={shareFallback.url} onFocus={(e) => e.currentTarget.select()} className="field !mt-1 !min-h-9 text-xs" />
                  </label>
                )}
                {rowError?.id === o.id && <p id={`error-${o.id}`} role="alert" className="mt-3 text-sm text-[var(--color-destructive)]">{rowError.message}</p>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
