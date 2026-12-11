import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

// A minimal toast / notice system (no dependency). Mounted once in Layout, so it
// lives inside the router and toasts can carry a link (e.g. "View cart").
export type ToastTone = 'success' | 'error' | 'info'
export type ToastInput = { message: string; tone?: ToastTone; action?: { label: string; to: string } }
type Toast = ToastInput & { id: number; tone: ToastTone }

const ToastContext = createContext<((t: ToastInput) => void) | null>(null)
const LIFETIME_MS = 3600
const MAX_VISIBLE = 3

const TONE_COLOR: Record<ToastTone, string> = {
  success: 'var(--color-success)',
  error: 'var(--color-destructive)',
  info: 'var(--color-border)',
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  const timers = useRef(new Map<number, number>())

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id))
    const handle = timers.current.get(id)
    if (handle !== undefined) window.clearTimeout(handle)
    timers.current.delete(id)
  }, [])

  const notify = useCallback(
    (t: ToastInput) => {
      const id = nextId.current++
      setToasts((list) => [...list, { ...t, id, tone: t.tone ?? 'success' }].slice(-MAX_VISIBLE))
      timers.current.set(id, window.setTimeout(() => dismiss(id), LIFETIME_MS))
    },
    [dismiss],
  )

  useEffect(() => {
    const all = timers.current
    return () => all.forEach((h) => window.clearTimeout(h))
  }, [])

  const value = useMemo(() => notify, [notify])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-5 sm:items-end"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex w-full max-w-sm items-center gap-3 border border-l-4 border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3 text-sm shadow-lg"
            style={{ borderLeftColor: TONE_COLOR[t.tone] }}
          >
            <span className="flex-1">{t.message}</span>
            {t.action && (
              <Link
                to={t.action.to}
                onClick={() => dismiss(t.id)}
                className="shrink-0 font-bold text-[var(--color-primary)] underline-offset-2 hover:underline"
              >
                {t.action.label}
              </Link>
            )}
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="shrink-0 text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): (t: ToastInput) => void {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
