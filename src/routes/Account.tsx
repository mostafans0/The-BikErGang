import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '@/auth'
import { TextField } from '@/components/Field'
import { Spinner } from '@/components/Spinner'
import { ApiError } from '@/lib/api'

type Mode = 'login' | 'register'
const RETURN_TARGETS = ['/garage', '/outfits', '/fitting-room']
type Errors = { name?: string; email?: string; password?: string }

// Sign in / create account. Signed in, it shows the account and a sign-out.
export default function Account() {
  const { user, login, register, logout } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // Where to go after signing in. Only these exact in-app pages are honoured —
  // an allow-list, so a crafted link can never send someone off-site.
  const wanted = params.get('next')
  const next = wanted && RETURN_TARGETS.includes(wanted) ? wanted : null

  const [mode, setMode] = useState<Mode>('login')
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const set = (key: keyof typeof form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
    setFormError('')
  }

  // Quick client-side checks for instant feedback; the server validates again
  // and is the authority.
  const validate = (): Errors => {
    const e: Errors = {}
    if (mode === 'register' && !form.name.trim()) e.name = 'Name is required.'
    if (!form.email.trim()) e.email = 'E-mail is required.'
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) e.email = 'Enter a valid e-mail address.'
    if (!form.password) e.password = 'Password is required.'
    else if (mode === 'register' && form.password.length < 8) e.password = 'Password must be at least 8 characters.'
    return e
  }

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    setFormError('')
    try {
      if (mode === 'login') await login(form.email.trim(), form.password)
      else await register(form.name.trim(), form.email.trim(), form.password)
      setForm({ name: '', email: '', password: '' })
      if (next) navigate(next)
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors({ name: e.fields.name, email: e.fields.email, password: e.fields.password })
        setFormError(e.message)
      } else setFormError('Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (user === undefined) return <Spinner label="Checking your session…" />

  if (user) {
    return (
      <div className="mx-auto max-w-2xl px-5 py-12 lg:px-8">
        <p className="eyebrow">Account</p>
        <h1 className="section-title mt-3">Hi, {user.name.split(' ')[0]}.</h1>
        <dl className="mt-8 border border-[var(--color-border)] bg-[var(--color-card)] p-6 text-sm">
          <div className="flex justify-between gap-4 border-b border-[var(--color-border)] pb-3">
            <dt className="text-[var(--color-muted-foreground)]">Name</dt>
            <dd>{user.name}</dd>
          </div>
          <div className="flex justify-between gap-4 pt-3">
            <dt className="text-[var(--color-muted-foreground)]">E-mail</dt>
            <dd>{user.email}</dd>
          </div>
        </dl>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/garage" className="btn-secondary">My garage</Link>
          <Link to="/outfits" className="btn-secondary">My outfits</Link>
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setFormError('')
              try {
                await logout()
              } catch {
                setFormError('Could not sign out. Check your connection and try again.')
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
        {formError && (
          <p role="alert" className="mt-4 text-sm text-[var(--color-destructive)]">
            {formError}
          </p>
        )}
        <p className="mt-4 text-xs leading-5 text-[var(--color-muted-foreground)]">
          Signing out ends your session on every device. Sessions also expire on their own after a period of time.
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-md px-5 py-12 lg:px-8">
      <p className="eyebrow">Account</p>
      <h1 className="section-title mt-3">{mode === 'login' ? 'Sign in.' : 'Create your account.'}</h1>
      <p className="mt-4 text-[var(--color-muted-foreground)]">
        Your garage and saved Fitting Room outfits are kept on your account.
      </p>

      <div className="mt-8 flex border border-[var(--color-border)]" role="group" aria-label="Sign in or create an account">
        {(['login', 'register'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => { setMode(m); setErrors({}); setFormError('') }}
            className="flex-1 px-4 py-3 text-sm font-bold"
            style={{
              background: mode === m ? 'var(--color-primary)' : 'var(--color-card)',
              color: mode === m ? 'var(--color-primary-foreground)' : 'var(--color-muted-foreground)',
            }}
          >
            {m === 'login' ? 'Sign in' : 'Create account'}
          </button>
        ))}
      </div>

      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-4 border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        {formError && (
          <p role="alert" className="border border-[var(--color-destructive)] p-3 text-sm text-[var(--color-destructive)]">
            {formError}
          </p>
        )}
        {mode === 'register' && (
          <TextField id="name" label="Name" required value={form.name} onChange={(v) => set('name', v)} error={errors.name} autoComplete="name" />
        )}
        <TextField id="email" label="E-mail" type="email" required value={form.email} onChange={(v) => set('email', v)} error={errors.email} autoComplete="email" />
        <TextField
          id="password"
          label="Password"
          type="password"
          required
          value={form.password}
          onChange={(v) => set('password', v)}
          error={errors.password}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        />
        <button type="submit" className="btn-primary mt-2" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>
      </form>
    </div>
  )
}
