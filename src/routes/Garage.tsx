import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/auth'
import { TextField, SelectField } from '@/components/Field'
import { EmptyState } from '@/components/EmptyState'
import { Spinner } from '@/components/Spinner'
import { api, ApiError, type Motorcycle } from '@/lib/api'

const CATEGORIES = ['Naked', 'Sport', 'Touring', 'Adventure', 'Cruiser', 'Scooter']
const emptyForm = { year: '', make: '', model: '', category: 'Naked', engine: '' }
type Form = typeof emptyForm
type FormErrors = Partial<Record<keyof Form, string>>

const toForm = (m: Motorcycle): Form => ({
  year: String(m.year),
  make: m.make,
  model: m.model,
  category: m.category,
  engine: m.engineCc === null ? '' : String(m.engineCc),
})

// Instant feedback in the browser. The API validates the same rules again and
// is the authority (see server/src/routes/motorcycles.ts).
function validate(form: Form): FormErrors {
  const next: FormErrors = {}
  const yearNum = Number(form.year)
  if (!form.year.trim()) next.year = 'Year is required.'
  else if (!Number.isInteger(yearNum) || yearNum < 1950 || yearNum > new Date().getFullYear() + 1)
    next.year = `Enter a year between 1950 and ${new Date().getFullYear() + 1}.`
  if (!form.make.trim()) next.make = 'Manufacturer is required.'
  else if (form.make.trim().length < 2) next.make = 'Manufacturer looks too short.'
  if (!form.model.trim()) next.model = 'Model is required.'
  if (form.engine.trim() && !/^\d{2,4}$/.test(form.engine.trim())) next.engine = 'Engine size in cc, e.g. 689 (or leave blank).'
  return next
}
const toBody = (form: Form) => ({
  year: Number(form.year),
  make: form.make.trim(),
  model: form.model.trim(),
  category: form.category,
  engineCc: form.engine.trim() ? Number(form.engine.trim()) : null,
})
// API field names → this form's field names.
const fromApiFields = (f: Record<string, string>): FormErrors => ({ year: f.year, make: f.make, model: f.model, category: f.category, engine: f.engineCc })

function BikeFields({ idPrefix, form, errors, set }: { idPrefix: string; form: Form; errors: FormErrors; set: (k: keyof Form, v: string) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <TextField id={`${idPrefix}year`} label="Year" required value={form.year} onChange={(v) => set('year', v)} error={errors.year} placeholder="2023" />
      <TextField id={`${idPrefix}make`} label="Manufacturer" required value={form.make} onChange={(v) => set('make', v)} error={errors.make} placeholder="Yamaha" />
      <TextField id={`${idPrefix}model`} label="Model" required value={form.model} onChange={(v) => set('model', v)} error={errors.model} placeholder="MT-07" />
      <SelectField id={`${idPrefix}category`} label="Category" value={form.category} onChange={(v) => set('category', v)} options={CATEGORIES} error={errors.category} />
      <TextField id={`${idPrefix}engine`} label="Engine cc (optional)" value={form.engine} onChange={(v) => set('engine', v)} error={errors.engine} placeholder="689" />
    </div>
  )
}

export default function Garage() {
  const { user, sessionEnded } = useAuth()
  const [bikes, setBikes] = useState<Motorcycle[] | null>(null)
  const [loadError, setLoadError] = useState('')

  const [form, setForm] = useState(emptyForm)
  const [errors, setErrors] = useState<FormErrors>({})
  const [formError, setFormError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState(emptyForm)
  const [editErrors, setEditErrors] = useState<FormErrors>({})
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)

  // A 401 mid-session means the token expired or was revoked: drop to signed-out.
  const handle = useCallback(
    (e: unknown): ApiError | null => {
      if (e instanceof ApiError) {
        if (e.status === 401) sessionEnded()
        return e
      }
      return null
    },
    [sessionEnded],
  )

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const r = await api.get<{ motorcycles: Motorcycle[] }>('/api/motorcycles')
      setBikes(r.motorcycles)
    } catch (e) {
      setLoadError(handle(e)?.message ?? 'Could not load your garage.')
    }
  }, [handle])

  useEffect(() => {
    if (user) void load()
    else setBikes(null)
  }, [user, load])

  if (user === undefined) return <Spinner label="Checking your session…" />
  if (!user) {
    return (
      <div className="mx-auto max-w-5xl px-5 py-12 lg:px-8">
        <p className="eyebrow">Compatibility context</p>
        <h1 className="section-title mt-3">My garage.</h1>
        <div className="mt-8">
          <EmptyState title="Sign in to open your garage" description="Your motorcycles are saved to your account, so they follow you to any device." actionLabel="Sign in or create an account" actionHref="/account?next=/garage" />
        </div>
      </div>
    )
  }

  const set = (key: keyof Form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
    setSuccess('')
    setFormError('')
  }

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const found = validate(form)
    setErrors(found)
    setSuccess('')
    if (Object.keys(found).length > 0) return
    setBusy(true)
    setFormError('')
    try {
      const r = await api.post<{ motorcycle: Motorcycle }>('/api/motorcycles', toBody(form))
      setSuccess(`${r.motorcycle.year} ${r.motorcycle.make} ${r.motorcycle.model} added to your garage.`)
      setForm(emptyForm)
      await load()
    } catch (e) {
      const err = handle(e)
      if (err) setErrors(fromApiFields(err.fields))
      setFormError(err?.message ?? 'Could not save the motorcycle.')
    } finally {
      setBusy(false)
    }
  }

  const startEdit = (m: Motorcycle) => {
    setEditingId(m.id)
    setEditForm(toForm(m))
    setEditErrors({})
    setRowError(null)
  }
  const saveEdit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!editingId) return
    const found = validate(editForm)
    setEditErrors(found)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    setRowError(null)
    try {
      await api.patch(`/api/motorcycles/${editingId}`, toBody(editForm))
      setEditingId(null)
      await load()
    } catch (e) {
      const err = handle(e)
      if (err) setEditErrors(fromApiFields(err.fields))
      setRowError({ id: editingId, message: err?.message ?? 'Could not save your changes.' })
    } finally {
      setBusy(false)
    }
  }
  const act = async (id: string, run: () => Promise<unknown>, fallback: string) => {
    setBusy(true)
    setRowError(null)
    try {
      await run()
      await load()
    } catch (e) {
      setRowError({ id, message: handle(e)?.message ?? fallback })
    } finally {
      setBusy(false)
    }
  }

  const hasErrors = Object.values(errors).some(Boolean)

  return (
    <div className="mx-auto max-w-5xl px-5 py-12 lg:px-8">
      <p className="eyebrow">Compatibility context</p>
      <h1 className="section-title mt-3">My garage.</h1>
      <p className="mt-4 max-w-2xl text-[var(--color-muted-foreground)]">
        Add your motorcycle to tailor gear compatibility. Your garage is saved to your account.
      </p>

      <form onSubmit={submit} noValidate className="mt-8 border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="font-heading text-xl font-bold">Add a motorcycle</h2>
        {success && (
          <p role="status" className="mt-4 border border-[var(--color-success)] p-3 text-sm text-[var(--color-success)]">
            {success}
          </p>
        )}
        {(hasErrors || formError) && (
          <p role="alert" className="mt-4 border border-[var(--color-destructive)] p-3 text-sm text-[var(--color-destructive)]">
            {formError || 'Please fix the highlighted fields below.'}
          </p>
        )}
        <div className="mt-5">
          <BikeFields idPrefix="" form={form} errors={errors} set={set} />
        </div>
        <button type="submit" className="btn-primary mt-6" disabled={busy}>
          {busy ? 'Saving…' : 'Add motorcycle'}
        </button>
      </form>

      {loadError ? (
        <div className="mt-8">
          <EmptyState tone="error" title="Could not load your garage" description={loadError} />
          <button type="button" className="btn-secondary mt-4" onClick={() => void load()}>Try again</button>
        </div>
      ) : bikes === null ? (
        <Spinner label="Loading your garage…" />
      ) : bikes.length === 0 ? (
        <div className="mt-8">
          <EmptyState title="Your garage is empty" description="Add a motorcycle above to set your compatibility context." />
        </div>
      ) : (
        <ul className="mt-8 grid gap-5 md:grid-cols-2">
          {bikes.map((m) => (
            <li
              key={m.id}
              className="border bg-[var(--color-card)] p-6"
              style={{ borderColor: m.isActive ? 'var(--color-primary)' : 'var(--color-border)' }}
            >
              {editingId === m.id ? (
                <form onSubmit={saveEdit} noValidate>
                  <h3 className="font-heading text-lg font-bold">Edit motorcycle</h3>
                  <div className="mt-4">
                    <BikeFields
                      idPrefix={`edit-${m.id}-`}
                      form={editForm}
                      errors={editErrors}
                      set={(k, v) => { setEditForm((f) => ({ ...f, [k]: v })); setEditErrors((e) => ({ ...e, [k]: undefined })) }}
                    />
                  </div>
                  <div className="mt-5 flex gap-3">
                    <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
                    <button type="button" className="btn-secondary" onClick={() => setEditingId(null)}>Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="font-mono text-xs uppercase tracking-widest text-[var(--color-muted-foreground)]">
                    {m.year} {m.make} · {m.category}
                  </p>
                  <h3 className="mt-2 font-heading text-2xl font-bold">{m.model}</h3>
                  <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">{m.engineCc === null ? '—' : `${m.engineCc} cc`}</p>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    {m.isActive ? (
                      <span className="inline-flex items-center gap-2 text-sm text-[var(--color-primary)]">✓ Active motorcycle</span>
                    ) : (
                      <button type="button" className="btn-secondary" disabled={busy} onClick={() => void act(m.id, () => api.patch(`/api/motorcycles/${m.id}`, { isActive: true }), 'Could not set the active motorcycle.')}>
                        Set active
                      </button>
                    )}
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => startEdit(m)}>Edit</button>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      aria-label={`Remove ${m.year} ${m.make} ${m.model}`}
                      onClick={() => {
                        if (window.confirm(`Remove ${m.year} ${m.make} ${m.model} from your garage?`)) void act(m.id, () => api.del(`/api/motorcycles/${m.id}`), 'Could not remove the motorcycle.')
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </>
              )}
              {rowError?.id === m.id && (
                <p role="alert" className="mt-4 text-sm text-[var(--color-destructive)]">{rowError.message}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
