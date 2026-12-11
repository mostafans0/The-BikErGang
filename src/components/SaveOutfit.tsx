import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/auth'
import { useToast } from '@/components/Toast'
import { api, ApiError, type Outfit, type OutfitItem } from '@/lib/api'

type Measurements = { heightCm: number; chestCm: number; waistCm: number; hipCm: number }
type Source = { id: string; name: string }

// Save the outfit currently on the avatar to the signed-in rider's account —
// as a new outfit, or (when the fitting room was opened from a saved outfit, or
// after saving one here) by replacing that saved outfit's items.
// The server re-validates every item against the catalog and computes the
// scores itself, so what is stored is the server's verdict, not the browser's.
export function SaveOutfit({
  measurements,
  items,
  source = null,
  onSourceChange,
}: {
  measurements: Measurements
  items: OutfitItem[]
  /** The saved outfit this session came from; enables "Update this saved outfit". */
  source?: Source | null
  onSourceChange?: (s: Source | null) => void
}) {
  const { user, sessionEnded } = useAuth()
  const notify = useToast()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<{ outfit: Outfit; how: 'saved' | 'updated' | 'updated-kept' } | null>(null)
  const [updateMeasurements, setUpdateMeasurements] = useState(false)

  // "Saved …" describes the outfit that was on the avatar at that moment. Once
  // the rider changes anything, it no longer describes what they are looking at.
  const outfitKey = JSON.stringify([measurements, items])
  useEffect(() => {
    setSaved(null)
  }, [outfitKey])

  const report = (e: unknown, fallback: string) => {
    if (e instanceof ApiError) {
      if (e.status === 401) sessionEnded()
      // Show the most specific message the server gave.
      setError(Object.values(e.fields)[0] ?? e.message)
    } else setError(fallback)
  }

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setError('')
    setSaved(null)
    if (!name.trim()) return setError('Give the outfit a name.')
    if (items.length === 0) return setError('Put at least one item on the avatar first.')
    setBusy(true)
    try {
      const r = await api.post<{ outfit: Outfit }>('/api/outfits', { name: name.trim(), measurements, items })
      setSaved({ outfit: r.outfit, how: 'saved' })
      setName('')
      onSourceChange?.({ id: r.outfit.id, name: r.outfit.name })
      notify({ message: `Saved “${r.outfit.name}”.`, action: { label: 'My outfits', to: '/outfits' } })
    } catch (e) {
      report(e, 'Could not save the outfit.')
    } finally {
      setBusy(false)
    }
  }

  // Replace the saved outfit's items with what is worn now. Its measurements are
  // kept unless the rider ticks the box (the server re-scores either way).
  const update = async () => {
    if (!source) return
    setError('')
    setSaved(null)
    if (items.length === 0) return setError('Put at least one item on the avatar first.')
    setBusy(true)
    try {
      const body = updateMeasurements ? { items, measurements } : { items }
      const r = await api.patch<{ outfit: Outfit }>(`/api/outfits/${encodeURIComponent(source.id)}`, body)
      setSaved({ outfit: r.outfit, how: updateMeasurements ? 'updated' : 'updated-kept' })
      onSourceChange?.({ id: r.outfit.id, name: r.outfit.name })
      notify({ message: `Updated “${r.outfit.name}”.`, action: { label: 'My outfits', to: '/outfits' } })
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        onSourceChange?.(null)
        setError(`“${source.name}” no longer exists on your account — save this as a new outfit instead.`)
      } else report(e, 'Could not update the outfit.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border border-border bg-card p-5">
      <h2 className="font-heading text-lg font-bold">Save this outfit</h2>
      {!user ? (
        <p className="mt-2 text-sm text-muted-foreground">
          <Link to="/account?next=/fitting-room" className="text-primary underline underline-offset-2">Sign in</Link> to
          keep outfits on your account.
        </p>
      ) : (
        <>
          {source && (
            <div className="mt-3 border border-border p-3">
              <p className="text-sm">
                Editing your saved outfit <span className="font-medium">“{source.name}”</span>.
              </p>
              <label className="mt-2 flex items-start gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={updateMeasurements}
                  onChange={(e) => setUpdateMeasurements(e.target.checked)}
                  className="mt-0.5 accent-[var(--color-primary)]"
                />
                Also replace its measurements with this avatar's (otherwise they stay as saved)
              </label>
              <button type="button" className="btn-primary mt-3 !min-h-10 px-3 text-xs" disabled={busy} onClick={() => void update()}>
                {busy ? 'Saving…' : 'Update this saved outfit'}
              </button>
            </div>
          )}
          <form onSubmit={save} noValidate className="mt-3">
            <label htmlFor="outfit-name" className="text-sm font-medium">{source ? 'Or save as a new outfit' : 'Outfit name'}</label>
            <div className="mt-2 flex gap-2">
              <input
                id="outfit-name"
                value={name}
                maxLength={60}
                onChange={(e) => { setName(e.target.value); setError(''); setSaved(null) }}
                placeholder="Weekend ride"
                className="field !mt-0 min-w-0 flex-1"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'outfit-name-error' : undefined}
              />
              <button type="submit" className={source ? 'btn-secondary' : 'btn-primary'} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
            {error && <p id="outfit-name-error" role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
            {saved && (
              <p role="status" className="mt-2 text-sm" style={{ color: 'var(--color-success)' }}>
                {saved.how === 'saved' ? 'Saved' : 'Updated'} “{saved.outfit.name}” — scored {saved.outfit.scores.overall} ({saved.outfit.scores.grade}){saved.how === 'updated-kept' ? ' on its saved measurements' : ''}.{' '}
                <Link to="/outfits" className="underline underline-offset-2">View my outfits</Link>
              </p>
            )}
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Saving stores this outfit and your four body measurements (height, chest, waist, hips) on your account. Your
              photo is never sent.
            </p>
          </form>
        </>
      )}
    </div>
  )
}
