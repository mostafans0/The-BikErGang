// Fitting-room stage chrome: the camera view bar, the stage toolbar (auto
// rotate, compare, snapshot, fullscreen, help) and the first-visit coach marks.
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { ViewName } from '@/components/AvatarModel'

// ------------------------------------------------------------------ icons ---
const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
)
const IconRotate = () => (
  <Svg>
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 3v6h-6" />
  </Svg>
)
const IconCompare = () => (
  <Svg>
    <path d="M12 3v18" />
    <rect x="3" y="6" width="6" height="12" />
    <path d="M15 6h6v12h-6" strokeDasharray="2 2" />
  </Svg>
)
const IconCamera = () => (
  <Svg>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </Svg>
)
const IconExpand = () => (
  <Svg>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Svg>
)
const IconShrink = () => (
  <Svg>
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </Svg>
)
const IconBody = () => (
  <Svg>
    <circle cx="12" cy="4.5" r="2" />
    <path d="M12 7v8M8 10h8M12 15l-3 6M12 15l3 6" />
  </Svg>
)

// --------------------------------------------------------------- view bar ---
const VIEWS: { name: ViewName; label: string; title: string }[] = [
  { name: 'full', label: 'Full body', title: 'Full body view' },
  { name: 'front', label: 'Front', title: 'Front view' },
  { name: 'back', label: 'Back', title: 'Back view' },
  { name: 'left', label: 'Left', title: 'Left side view' },
  { name: 'right', label: 'Right', title: 'Right side view' },
  { name: 'helmet', label: 'Helmet', title: 'Close-up: helmet' },
  { name: 'jacket', label: 'Jacket', title: 'Close-up: jacket' },
  { name: 'gloves', label: 'Gloves', title: 'Close-up: gloves' },
  { name: 'trousers', label: 'Trousers', title: 'Close-up: trousers' },
  { name: 'boots', label: 'Boots', title: 'Close-up: boots' },
]

const chip = (on: boolean) => ({
  borderColor: on ? 'var(--color-primary)' : 'var(--color-border)',
  color: on ? 'var(--color-primary)' : 'var(--color-muted-foreground)',
  background: on ? 'color-mix(in srgb, var(--color-primary) 12%, rgba(0,0,0,0.55))' : 'rgba(0,0,0,0.45)',
})

export function ViewBar({ active, onView }: { active: ViewName | null; onView: (v: ViewName) => void }) {
  return (
    <div
      role="toolbar"
      aria-label="Camera views"
      className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 overflow-x-auto border-t border-border/60 px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      style={{ background: 'linear-gradient(to top, rgba(11,12,13,0.85), rgba(11,12,13,0.35))' }}
    >
      {VIEWS.map((v, i) => (
        <span key={v.name} className="flex shrink-0 items-center gap-1.5">
          {i === 5 && <span aria-hidden className="mx-1 h-4 w-px bg-border" />}
          <button
            type="button"
            onClick={() => onView(v.name)}
            aria-pressed={active === v.name}
            title={v.title}
            className="flex h-8 shrink-0 items-center gap-1.5 border px-2.5 font-mono text-[10px] uppercase tracking-wider transition-colors hover:text-foreground"
            style={chip(active === v.name)}
          >
            {v.name === 'full' && <IconBody />}
            {v.label}
          </button>
        </span>
      ))}
    </div>
  )
}

// ----------------------------------------------------------------- toolbar ---
const toolBtn =
  'grid size-9 place-items-center border transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40'

export function StageToolbar({
  autoRotate,
  onAutoRotate,
  canCompare,
  comparing,
  onCompare,
  onSnapshot,
  snapping,
  fullscreenSupported,
  fullscreen,
  onFullscreen,
  onHelp,
}: {
  autoRotate: boolean
  onAutoRotate: () => void
  canCompare: boolean
  comparing: boolean
  onCompare: (on: boolean) => void
  onSnapshot: () => void
  snapping: boolean
  fullscreenSupported: boolean
  fullscreen: boolean
  onFullscreen: () => void
  onHelp: () => void
}) {
  const end = () => onCompare(false)
  const isKey = (k: string) => k === ' ' || k === 'Enter'
  return (
    <div role="toolbar" aria-label="Stage tools" className="flex flex-col items-center gap-1.5 sm:flex-row">
      <button
        type="button"
        onClick={onAutoRotate}
        aria-pressed={autoRotate}
        aria-label="Auto-rotate 360°"
        title={autoRotate ? 'Stop auto-rotate' : 'Auto-rotate 360°'}
        className={toolBtn}
        style={chip(autoRotate)}
      >
        <IconRotate />
      </button>
      <button
        type="button"
        disabled={!canCompare}
        aria-pressed={comparing}
        aria-label="Compare: hold to show your previous outfit"
        title={canCompare ? 'Hold to see your previous outfit' : 'Change a piece first, then hold to compare'}
        className={`${toolBtn} touch-none select-none`}
        style={chip(comparing)}
        onPointerDown={(e) => {
          if (!canCompare || e.button > 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture?.(e.pointerId)
          onCompare(true)
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyDown={(e) => {
          if (!isKey(e.key)) return
          e.preventDefault()
          if (!e.repeat && canCompare) onCompare(true)
        }}
        onKeyUp={(e) => isKey(e.key) && end()}
        onBlur={end}
        onContextMenu={(e) => e.preventDefault()}
      >
        <IconCompare />
      </button>
      <button
        type="button"
        onClick={onSnapshot}
        disabled={snapping}
        aria-label="Download outfit image"
        title="Download outfit image (PNG)"
        className={toolBtn}
        style={chip(false)}
      >
        <IconCamera />
      </button>
      {fullscreenSupported && (
        <button
          type="button"
          onClick={onFullscreen}
          aria-pressed={fullscreen}
          aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          className={toolBtn}
          style={chip(fullscreen)}
        >
          {fullscreen ? <IconShrink /> : <IconExpand />}
        </button>
      )}
      <button
        type="button"
        onClick={onHelp}
        aria-label="Show the fitting room tips"
        title="How it works"
        className={`${toolBtn} font-mono text-sm font-bold`}
        style={chip(false)}
      >
        ?
      </button>
    </div>
  )
}

// ------------------------------------------------------------ coach marks ---
export const ONBOARDED_KEY = 'bg.fittingRoom.onboarded'

export const COACH_STEPS = [
  {
    title: 'This is your avatar',
    body: 'Built from your photo or your height and body type. Drag to rotate, use the view bar for close-ups, and “Start over” to rebuild it.',
  },
  {
    title: 'Pick gear and colours',
    body: 'Choose real products for each slot and tap a swatch to change the colour — the camera zooms to the piece you changed. Or start from a ready-made look.',
  },
  {
    title: 'Add to cart',
    body: 'Trying on never touches your cart. Add single items, or the whole outfit in one go, from “Your outfit”.',
  },
] as const

export function CoachMarks({
  step,
  onStep,
  onClose,
  targets,
}: {
  step: number
  onStep: (n: number) => void
  onClose: () => void
  targets: RefObject<HTMLElement | null>[]
}) {
  const nextRef = useRef<HTMLButtonElement | null>(null)
  const last = step === COACH_STEPS.length - 1
  const s = COACH_STEPS[step]

  // Bring the step's target into view and highlight it.
  useEffect(() => {
    const el = targets[step]?.current
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    // Top of the target under the sticky navbar; the tip card sits at the bottom.
    el.style.scrollMarginTop = '96px'
    el.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    el.setAttribute('data-coach', 'on')
    nextRef.current?.focus({ preventScroll: true })
    return () => el.removeAttribute('data-coach')
  }, [step, targets])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="coach-title"
      aria-describedby="coach-body"
      className="fixed bottom-4 left-1/2 z-50 w-[min(92vw,380px)] -translate-x-1/2 border border-primary bg-card p-4 shadow-[0_12px_40px_rgba(0,0,0,0.6)]"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-primary">
          Tip {step + 1} of {COACH_STEPS.length}
        </p>
        <button type="button" onClick={onClose} aria-label="Close tips" className="-m-1 p-1 text-xs text-muted-foreground hover:text-foreground">
          ✕
        </button>
      </div>
      <h2 id="coach-title" className="mt-1 font-heading text-base font-bold">
        {s.title}
      </h2>
      <p id="coach-body" className="mt-1 text-sm leading-6 text-muted-foreground">
        {s.body}
      </p>
      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={onClose} className="text-xs text-muted-foreground hover:text-foreground">
          Skip tips
        </button>
        <span className="flex-1" />
        {step > 0 && (
          <button type="button" onClick={() => onStep(step - 1)} className="btn-secondary h-9 px-3 text-xs">
            Back
          </button>
        )}
        <button ref={nextRef} type="button" onClick={() => (last ? onClose() : onStep(step + 1))} className="btn-primary h-9 px-4 text-xs">
          {last ? 'Got it' : 'Next'}
        </button>
      </div>
    </div>
  )
}
