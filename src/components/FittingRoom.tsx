import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { estimateMeasurements, type Landmark2D, type Vec3 } from '@/features/fitting-room/estimate'
import {
  averageSkinTone,
  BUILD_LABEL,
  classifyBuild,
  DEFAULT_SKIN,
  rgbToHex,
  type RGB,
} from '@/features/fitting-room/appearance'
import { assessOutfit, closestProductSize, engineSize, idealSizeFor, inProductSizes, SLOT_LABEL } from '@/features/fitting-room/fit'
import { avatarScale, SLOT_ORDER } from '@/features/fitting-room/avatar'
import type { ColorOption, Wardrobe, WardrobeItem } from '@/features/fitting-room/catalog'
import type { WearSpec } from '@/features/fitting-room/wearable'
import { manualProfile } from '@/features/fitting-room/profileStore'
import { SaveOutfit } from '@/components/SaveOutfit'
import { OutfitSummary, type SummaryRow } from '@/components/OutfitSummary'
import {
  findWardrobeItem,
  loadSession,
  profileFromMeasurements,
  resolveOutfit,
  resolveRequests,
  saveSession,
  type ResolvedPiece,
  type StoredOutfit,
  type WearRequest,
} from '@/features/fitting-room/session'
import { getProduct } from '@/data/catalog'
import { api, ApiError, type Outfit } from '@/lib/api'
import { useStore } from '@/store'
import type { AvatarProfile, Build, OutfitPiece, Size, Slot } from '@/features/fitting-room/types'
import type { WornMap, PoseName, StageApi, ViewName, ViewRequest } from '@/components/AvatarModel'
import { CoachMarks, ONBOARDED_KEY, StageToolbar, ViewBar } from '@/components/StageControls'
import { READY_LOOKS, type ReadyLook } from '@/features/fitting-room/looks'
import {
  allBlack,
  budgetOutfit,
  colorTokens,
  completeOutfit,
  EMPTY_FILTER,
  filterActive,
  FILL_ORDER,
  goesWellWith,
  matchesFilter,
  matchTo,
  metaOf,
  randomOutfit,
  sameBrand,
  styleOutfit,
  type Draft,
  type GearFilter,
  type Pick,
  type Plan,
} from '@/features/fitting-room/recommend'
import { explainOutfit, type Tone } from '@/features/fitting-room/explain'
import { copyText, decodeLook, lookShareUrl } from '@/features/fitting-room/share'
import { StyleAssistant, type ActionMessage, type MatchPreview, type PresetKey } from '@/components/StyleAssistant'
import { formatPrice } from '@/lib/money'

const AvatarModel = lazy(() => import('@/components/AvatarModel').then((m) => ({ default: m.AvatarModel })))

const MP_VERSION = '0.10.14'
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'

const GRADE_COLOR: Record<string, string> = { A: '#34d399', B: '#60a5fa', C: '#fbbf24', D: '#fb923c', F: '#f87171' }
const VERDICT_COLOR: Record<string, string> = { good: '#34d399', loose: '#fbbf24', tight: '#f87171' }
// Size verdicts come from generic size bands, so they are worded as estimates.
const VERDICT_LABEL: Record<string, string> = { good: 'est. your size', loose: 'est. roomy', tight: 'est. snug' }
const TONE_COLOR: Record<Tone, string> = { good: '#34d399', ok: '#fbbf24', weak: '#f87171', na: 'var(--color-muted-foreground)' }
const swatchBg = (c: { hex: string; accent: string; twoTone: boolean }) =>
  c.twoTone ? `linear-gradient(135deg, ${c.hex} 50%, ${c.accent} 50%)` : c.hex
const BUILDS: Build[] = ['slim', 'regular', 'athletic', 'broad']

const clampN = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

type Mode = 'upload' | 'analyzing' | 'studio'
type Worn = {
  slug: string
  name: string
  color: string // main colour (scoring)
  colorName: string // the chosen colourway, e.g. "Black/Red"
  accent: string
  twoTone: boolean
  size: string // the product's own size: "L", or an EU size such as "44" for boots
  image: string
  glb: string
  wear: WearSpec
  wearGlb: string
}
type Selected = Partial<Record<Slot, Worn>>

function wornFrom(item: WardrobeItem, color: ColorOption, size: string): Worn {
  return {
    slug: item.slug,
    name: item.name,
    color: color.hex,
    colorName: color.name,
    accent: color.accent,
    twoTone: color.twoTone,
    size,
    image: item.image,
    glb: item.glb,
    wear: item.wear,
    wearGlb: item.wearGlb,
  }
}

const fromResolved = (pieces: Partial<Record<Slot, ResolvedPiece>>): Selected => {
  const out: Selected = {}
  for (const slot of Object.keys(pieces) as Slot[]) {
    const r = pieces[slot]
    if (r) out[slot] = wornFrom(r.item, r.color, r.size)
  }
  return out
}

// The close-up the camera flies to when a slot's product or colour changes.
const SLOT_VIEW: Record<Slot, ViewName> = { helmet: 'helmet', jacket: 'jacket', back: 'jacket', gloves: 'gloves', pants: 'trousers', boots: 'boots' }
/** What the avatar visibly wears (product + colourway per slot); size changes don't count. */
const lookKey = (s: Selected) => SLOT_ORDER.map((k) => (s[k] ? `${s[k]!.slug}:${s[k]!.colorName}` : '-')).join('|')

const fullscreenElement = (): Element | null =>
  document.fullscreenElement ?? (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ?? null
const fullscreenSupported = () =>
  typeof document !== 'undefined' &&
  !!(document.fullscreenEnabled || (document as Document & { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled)

const onboarded = () => {
  try {
    return localStorage.getItem(ONBOARDED_KEY) === '1'
  } catch {
    return true // storage blocked: don't nag on every visit
  }
}

/** Wrap `text` to lines no wider than `max` px in `ctx`'s current font. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const tryLine = line ? `${line} ${word}` : word
    if (ctx.measureText(tryLine).width > max && line) {
      lines.push(line)
      line = word
    } else line = tryLine
  }
  if (line) lines.push(line)
  return lines
}

/** The rendered frame plus a branded footer listing the outfit. */
function composeOutfitImage(frame: HTMLCanvasElement, pieces: string[]): HTMLCanvasElement {
  const w = frame.width
  const u = Math.max(1, w / 900) // layout unit, scales with the capture's resolution
  const pad = Math.round(20 * u)
  const titleSize = Math.round(15 * u)
  const lineSize = Math.round(13 * u)
  const lineH = Math.round(lineSize * 1.5)
  const probe = document.createElement('canvas').getContext('2d')!
  probe.font = `${lineSize}px ui-sans-serif, system-ui, sans-serif`
  const lines = pieces.length ? wrapText(probe, pieces.join('  ·  '), w - pad * 2) : ['No gear selected']
  const footerH = pad * 2 + titleSize + Math.round(8 * u) + lines.length * lineH
  const out = document.createElement('canvas')
  out.width = w
  out.height = frame.height + footerH
  const ctx = out.getContext('2d')!
  ctx.drawImage(frame, 0, 0)
  ctx.fillStyle = '#0b0c0d'
  ctx.fillRect(0, frame.height, w, footerH)
  ctx.fillStyle = '#e4422b'
  ctx.fillRect(0, frame.height, w, Math.max(2, Math.round(2 * u)))
  let y = frame.height + pad + titleSize
  ctx.font = `700 ${titleSize}px ui-sans-serif, system-ui, sans-serif`
  ctx.fillStyle = '#f2f0ea'
  ctx.fillText('THE BIKERGANG — FITTING ROOM', pad, y)
  y += Math.round(8 * u)
  ctx.font = `${lineSize}px ui-sans-serif, system-ui, sans-serif`
  ctx.fillStyle = '#999b9e'
  for (const l of lines) {
    y += lineH
    ctx.fillText(l, pad, y - Math.round(lineH * 0.3))
  }
  return out
}

/** A dismissible message in the studio, optionally linking somewhere. */
type Notice = { id: string; text: string; link?: { label: string; to: string } }
const MAX_WEAR_SLUGS = 24 // a ?wear= list longer than any real cart is truncated

/** The product's own size closest to the body's ideal (letter or EU). */
const pickSize = (ideal: Size, available: string[]): string => closestProductSize(ideal, available)

function sampleSkin(img: HTMLImageElement, image: Landmark2D[] | null): RGB[] {
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return []
  ctx.drawImage(img, 0, 0)
  const samples: RGB[] = []
  let cx = canvas.width / 2
  let cy = canvas.height * 0.18
  let span = canvas.width * 0.08
  if (image && image[0]) {
    const nose = image[0]
    cx = nose.x * canvas.width
    cy = nose.y * canvas.height
    const lEar = image[7]
    const rEar = image[8]
    const earGap = lEar && rEar ? Math.abs(lEar.x - rEar.x) * canvas.width : canvas.width * 0.12
    span = Math.max(earGap * 0.3, 8)
  }
  const offs = [-0.3, 0, 0.3]
  for (const dx of offs) {
    for (const dy of offs) {
      const x = clampN(Math.round(cx + dx * span), 0, canvas.width - 1)
      const y = clampN(Math.round(cy + dy * span), 0, canvas.height - 1)
      const d = ctx.getImageData(x, y, 1, 1).data
      samples.push({ r: d[0], g: d[1], b: d[2] })
    }
  }
  return samples
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image failed to load'))
    img.src = url
  })
}

export function FittingRoom({ wardrobe }: { wardrobe: Wardrobe }) {
  // Restore the avatar + outfit saved on this device (validated; stale products
  // are dropped against the current wardrobe). Read once, on mount.
  const [restored] = useState(() => {
    const s = loadSession()
    const selected: Selected = s.profile ? fromResolved(resolveOutfit(wardrobe, s.profile, s.outfit)) : {}
    return { ...s, selected, explicit: (s.explicit ?? []).filter((slot) => selected[slot]) }
  })
  const [mode, setMode] = useState<Mode>(restored.profile ? 'studio' : 'upload')
  const [height, setHeight] = useState('')
  const [manualBuild, setManualBuild] = useState<Build>('regular')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [profile, setProfile] = useState<AvatarProfile | null>(restored.profile)
  const [selected, setSelected] = useState<Selected>(restored.selected)
  const [pose, setPose] = useState<PoseName>(restored.pose ?? 'relaxed')
  const [idle, setIdle] = useState(restored.idle ?? true)
  const { cart, wishlist } = useStore()
  // Slots the rider chose themselves (product, colour or size, or via a link).
  // "Complete", "Match" and "Budget" never change them; presets/random may, with Undo.
  const [explicit, setExplicit] = useState<Slot[]>(restored.explicit)
  const markExplicit = (slots: Slot[]) => setExplicit((prev) => [...new Set([...prev, ...slots])])
  const unmarkExplicit = (slots: Slot[]) => setExplicit((prev) => prev.filter((s) => !slots.includes(s)))
  // The slot the rider last edited: "Goes well with" suggests pieces for the others.
  const [focusSlot, setFocusSlot] = useState<Slot | null>(null)
  const [undo, setUndo] = useState<{ selected: Selected; explicit: Slot[] } | null>(null)
  const [actionMsg, setActionMsg] = useState<ActionMessage | null>(null)
  const [matchReq, setMatchReq] = useState<{ anchor: Slot; includeLocked: boolean } | null>(null)
  const [filter, setFilter] = useState<GearFilter>(EMPTY_FILTER)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [shareState, setShareState] = useState<{ status: 'copied' | 'manual'; url: string } | null>(null)
  // The saved outfit this session was opened from (?outfit=<id>) or last saved
  // as — lets "Update this saved outfit" replace its items instead of saving a copy.
  const [savedSource, setSavedSource] = useState<{ id: string; name: string } | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  // ?try= opens "Back to product"; it is kept in the URL as ?from= after the
  // request is applied so it survives a refresh.
  const [backSlug, setBackSlug] = useState<string | null>(() => searchParams.get('from') ?? searchParams.get('try'))
  const [notices, setNotices] = useState<Notice[]>([])
  // Several requested products for one slot: the first is worn, the rest are offered here.
  const [alternates, setAlternates] = useState<Partial<Record<Slot, WearRequest[]>>>({})
  // Requests that arrived before there was an avatar; applied once one is built.
  const pendingRef = useRef<{ reqs: WearRequest[]; replace?: boolean } | null>(null)
  const profileRef = useRef(profile)
  profileRef.current = profile
  const handledParams = useRef<string | null>(null)
  const [camOpen, setCamOpen] = useState(false)
  const [camReady, setCamReady] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)
  // --- Stage: camera views, auto-rotate, fullscreen, compare, snapshot, tips ---
  const [view, setView] = useState<ViewRequest>({ name: 'full', nonce: 0 })
  const [activeView, setActiveView] = useState<ViewName | null>('full')
  const requestView = useCallback((name: ViewName) => {
    setView((v) => ({ name, nonce: v.nonce + 1 }))
    setActiveView(name)
  }, [])
  const [autoRotate, setAutoRotate] = useState(false)
  const onUserInteract = useCallback(() => {
    setAutoRotate(false)
    setActiveView(null) // the user has orbited away from the named view
  }, [])
  const stageRef = useRef<HTMLElement | null>(null)
  const stageApi = useRef<StageApi | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [canFullscreen] = useState(fullscreenSupported)
  // Before/after: the outfit as it was before the most recent visible change.
  const [previous, setPrevious] = useState<Selected | null>(null)
  const [comparing, setComparing] = useState(false)
  const lastSelected = useRef<Selected>(restored.selected)
  const [snapping, setSnapping] = useState(false)
  const [coach, setCoach] = useState<number | null>(null)
  const wardrobeCardRef = useRef<HTMLDivElement | null>(null)
  const summaryRef = useRef<HTMLDivElement | null>(null)
  const coachTargets = useMemo(() => [stageRef, wardrobeCardRef, summaryRef], [])
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  // Persist the avatar + outfit (slug, colour, size per slot) on every change.
  useEffect(() => {
    const outfit: StoredOutfit = {}
    for (const slot of SLOT_ORDER) {
      const w = selected[slot]
      if (w) outfit[slot] = { slug: w.slug, colorName: w.colorName, size: w.size }
    }
    saveSession({ v: 1, profile, outfit: profile ? outfit : {}, pose, idle, explicit: profile ? explicit.filter((s) => selected[s]) : [] })
  }, [profile, selected, pose, idle, explicit])

  // Snapshot the outfit before each visible change (for the Compare button).
  useEffect(() => {
    const prev = lastSelected.current
    lastSelected.current = selected
    if (prev === selected || lookKey(prev) === lookKey(selected)) return
    setPrevious(Object.keys(prev).length ? prev : null)
  }, [selected])
  useEffect(() => {
    if (!previous) setComparing(false)
  }, [previous])
  // "Link copied" describes the outfit at that moment; any visible change clears it.
  const shownKey = lookKey(selected)
  useEffect(() => setShareState(null), [shownKey])

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!stageRef.current && fullscreenElement() === stageRef.current)
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [])

  // First visit to the studio: walk through the three tips once.
  useEffect(() => {
    if (mode === 'studio' && !onboarded()) setCoach(0)
  }, [mode])
  const closeCoach = useCallback(() => {
    setCoach(null)
    try {
      localStorage.setItem(ONBOARDED_KEY, '1')
    } catch {
      /* storage blocked */
    }
  }, [])

  function toggleFullscreen() {
    const el = stageRef.current as (HTMLElement & { webkitRequestFullscreen?: () => void }) | null
    if (!el) return
    const doc = document as Document & { webkitExitFullscreen?: () => void }
    if (fullscreenElement()) {
      if (doc.exitFullscreen) void doc.exitFullscreen().catch(() => {})
      else doc.webkitExitFullscreen?.()
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => addNotice({ id: 'fullscreen', text: 'Fullscreen is not available here.' }))
    } else {
      el.webkitRequestFullscreen?.()
    }
  }

  async function downloadImage() {
    const api = stageApi.current
    if (!api || snapping) return
    setSnapping(true)
    try {
      const frame = await api.capture()
      if (!frame) throw new Error('no frame')
      const pieces = SLOT_ORDER.filter((s) => shown[s]).map((s) => `${shown[s]!.name} (${shown[s]!.colorName})`)
      const image = composeOutfitImage(frame, pieces)
      const blob = await new Promise<Blob | null>((r) => image.toBlob(r, 'image/png'))
      if (!blob) throw new Error('no blob')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'bikergang-outfit.png'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    } catch {
      addNotice({ id: 'snapshot', text: 'Could not capture the outfit image. Try again once the avatar has loaded.' })
    } finally {
      setSnapping(false)
    }
  }

  const addNotice = (n: Notice) => setNotices((list) => [...list.filter((x) => x.id !== n.id), n])
  const dismissNotice = (id: string) => setNotices((list) => list.filter((x) => x.id !== id))

  /** Wear the requested products on top of `base` (only their slots change) and
   *  report anything the fitting room can't show. Returns the new outfit. */
  function applyRequests(p: AvatarProfile, reqs: WearRequest[], base: Selected): { outfit: Selected; slots: Slot[] } {
    const res = resolveRequests(wardrobe, p, reqs)
    for (const slug of res.unsupported) {
      const product = getProduct(slug)
      addNotice({
        id: `unsupported:${slug}`,
        text: product ? `${product.name} isn't available in the fitting room yet.` : `That product (${slug}) couldn't be found.`,
        link: product ? { label: 'View product', to: `/product/${slug}` } : undefined,
      })
    }
    setAlternates((prev) => ({ ...prev, ...res.alternates }))
    const worn = fromResolved(res.pieces)
    return { outfit: { ...base, ...worn }, slots: Object.keys(worn) as Slot[] }
  }

  /** Wear requested products (from a link). `replace` swaps the whole outfit
   *  (a shared look) and offers Undo; otherwise only the requested slots change. */
  function wear(reqs: WearRequest[], replace = false) {
    const p = profileRef.current
    if (!p) {
      // No avatar yet: remember the request and say so; initOutfit applies it.
      pendingRef.current = { reqs, replace }
      const names = reqs.map((r) => findWardrobeItem(wardrobe, r.slug)?.name).filter(Boolean)
      if (names.length) addNotice({ id: 'pending', text: `Build your avatar to try on ${names.join(', ')}.` })
      else applyRequests(manualProfile(175, 'regular', DEFAULT_SKIN), reqs, {}) // only reports unsupported ones
      return
    }
    const { outfit: next, slots } = applyRequests(p, reqs, {})
    if (!slots.length) return
    if (replace) {
      setUndo({ selected, explicit })
      setSelected(next)
      setExplicit(slots)
      setActionMsg({ text: 'Wearing a shared look on your avatar — your measurements are unchanged.', tone: 'ok', undo: true })
      requestView('full')
    } else {
      setSelected((prev) => ({ ...prev, ...next }))
      markExplicit(slots)
    }
  }

  async function openSavedOutfit(id: string) {
    addNotice({ id: 'outfit', text: 'Loading your saved outfit…' })
    try {
      const { outfit: o } = await api.get<{ outfit: Outfit }>(`/api/outfits/${encodeURIComponent(id)}`)
      let p = profileRef.current
      if (!p) {
        // No avatar on this device: rebuild one from the outfit's measurements.
        p = profileFromMeasurements(o.measurements, DEFAULT_SKIN)
        profileRef.current = p
        setProfile(p)
        setMode('studio')
      }
      const { outfit: next, slots } = applyRequests(p, o.items.map((i) => ({ slug: i.productSlug, color: i.colorName, size: i.size })), {})
      setSelected((prev) => ({ ...prev, ...next }))
      markExplicit(slots)
      setSavedSource({ id: o.id, name: o.name })
      addNotice({ id: 'outfit', text: `Wearing your saved outfit “${o.name}”.` })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        addNotice({ id: 'outfit', text: 'Sign in to open your saved outfits.', link: { label: 'Sign in', to: '/account?next=/outfits' } })
      } else if (e instanceof ApiError && (e.status === 404 || e.status === 400)) {
        addNotice({ id: 'outfit', text: 'That saved outfit could not be found.', link: { label: 'My outfits', to: '/outfits' } })
      } else {
        addNotice({ id: 'outfit', text: e instanceof ApiError ? e.message : 'Could not load the saved outfit.' })
      }
    }
  }

  // Query-param contract (see src/features/shop/tryOn.ts): ?try=&color=&size=,
  // ?wear=a,b,c (colour/size taken from the cart line), ?outfit=<id>. Applied
  // once, then removed from the URL so a refresh keeps the user's later changes.
  useEffect(() => {
    const trySlug = searchParams.get('try')
    const wearList = searchParams.get('wear')
    const outfitId = searchParams.get('outfit')
    const lookParam = searchParams.get('look')
    if (!trySlug && !wearList && !outfitId && !lookParam) {
      handledParams.current = null // consumed; the same link may be followed again later
      return
    }
    const sig = searchParams.toString()
    if (handledParams.current === sig) return // StrictMode re-run / same URL
    handledParams.current = sig
    setSearchParams(trySlug ? { from: trySlug } : {}, { replace: true })
    setBackSlug(trySlug)
    if (trySlug) {
      wear([{ slug: trySlug, color: searchParams.get('color') ?? undefined, size: searchParams.get('size') ?? undefined }])
    } else if (wearList) {
      const slugs = wearList.split(',').map((x) => x.trim()).filter(Boolean).slice(0, MAX_WEAR_SLUGS)
      wear(
        slugs.map((slug) => {
          const line = cart.find((l) => l.slug === slug)
          return { slug, color: line?.color, size: line?.size }
        }),
      )
    } else if (outfitId) {
      void openSavedOutfit(outfitId)
    } else if (lookParam) {
      const reqs = decodeLook(lookParam)
      if (reqs) wear(reqs, true)
      else addNotice({ id: 'look', text: 'That shared look link is incomplete or invalid.' })
    }
    // Handlers read the latest profile through profileRef; only the URL matters here.
  }, [searchParams])

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    setCamReady(false)
    setCamOpen(false)
  }

  async function openCamera() {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser does not expose a camera. Upload a photo or build manually instead.')
      return
    }
    setCamOpen(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      streamRef.current = stream
      const v = videoRef.current
      if (v) {
        v.srcObject = stream
        await v.play().catch(() => {})
        setCamReady(true)
      }
    } catch {
      setError('Camera access was blocked. Allow it in your browser, or upload a photo / build manually.')
      stopCamera()
    }
  }

  // Always release the camera when leaving the screen / unmounting.
  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  function captureFrame() {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
    stopCamera()
    canvas.toBlob((blob) => {
      if (!blob) {
        setError('Could not capture the frame. Try again, or upload a photo.')
        return
      }
      onPhoto(new File([blob], 'webcam.jpg', { type: 'image/jpeg' }))
    }, 'image/jpeg', 0.92)
  }

  const outfit: OutfitPiece[] = useMemo(
    () => SLOT_ORDER.filter((s) => selected[s]).map((s) => ({ slot: s, name: selected[s]!.name, color: selected[s]!.color, size: engineSize(selected[s]!.size) ?? 'M' })),
    [selected],
  )
  // While "Compare" is held the avatar shows the previous outfit; the outfit
  // state, the cart and the saved session are untouched.
  const shown: Selected = comparing && previous ? previous : selected
  const worn: WornMap = useMemo(() => {
    const m: WornMap = {}
    for (const s of SLOT_ORDER) {
      const sel = shown[s]
      if (sel) m[s] = { slug: sel.slug, color: sel.color, accent: sel.accent, twoTone: sel.twoTone, spec: sel.wear, wearGlb: sel.wearGlb, image: sel.image, glb: sel.glb }
    }
    return m
  }, [shown])
  const assessment = useMemo(() => (profile ? assessOutfit(profile, outfit) : null), [profile, outfit])
  const scale = useMemo(() => (profile ? avatarScale(profile) : { x: 1, y: 1, z: 1 }), [profile])
  // Measurement → body morph influences (girth deforms the mesh, not global scale).
  const morphs = useMemo(() => {
    const cl = (n: number) => Math.max(-0.5, Math.min(1.7, n))
    return profile
      ? { chest: cl((profile.chestCm - 100) / 38), waist: cl((profile.waistCm - 84) / 40), hips: cl((profile.hipCm - 98) / 42) }
      : { chest: 0, waist: 0, hips: 0 }
  }, [profile])

  function initOutfit(p: AvatarProfile) {
    const core: Slot[] = ['jacket', 'gloves', 'pants', 'boots']
    const next: Selected = {}
    for (const slot of core) {
      const item = wardrobe[slot][0]
      if (!item) continue
      next[slot] = wornFrom(item, item.colors[0], pickSize(idealSizeFor(slot, p), item.sizes))
    }
    // A product the rider asked to try before building the avatar goes on now.
    const pending = pendingRef.current
    pendingRef.current = null
    if (pending) dismissNotice('pending')
    profileRef.current = p
    if (pending) {
      const res = applyRequests(p, pending.reqs, pending.replace ? {} : next)
      setSelected(res.outfit)
      setExplicit(res.slots)
    } else {
      setSelected(next)
      setExplicit([])
    }
  }

  async function onPhoto(file: File) {
    setError('')
    setBusy(true)
    setMode('analyzing')
    try {
      const img = await loadImage(file)
      let world: Vec3[] | undefined
      let image: Landmark2D[] | undefined
      try {
        const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
        const vision = await FilesetResolver.forVisionTasks(WASM_URL)
        const landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
          runningMode: 'IMAGE',
          numPoses: 1,
        })
        const result = landmarker.detect(img)
        landmarker.close()
        world = result.worldLandmarks?.[0] as Vec3[] | undefined
        image = result.landmarks?.[0] as Landmark2D[] | undefined
      } catch {
        // pose model unavailable — fall through to skin-only + manual sizing
      }

      const skin = sampleSkin(img, image ?? null)
      const skinTone = skin.length ? rgbToHex(averageSkinTone(skin)) : DEFAULT_SKIN
      URL.revokeObjectURL(img.src)

      if (world && image && world.length >= 29) {
        const est = estimateMeasurements(world, image, height ? Number(height) : null)
        const m = est.measurements
        const build = classifyBuild(m.shoulderCm, m.waistCm)
        const p: AvatarProfile = {
          heightCm: m.heightCm ?? (height ? Number(height) : 175),
          shoulderCm: m.shoulderCm,
          chestCm: m.chestCm,
          waistCm: m.waistCm,
          hipCm: m.hipCm,
          inseamCm: m.inseamCm,
          torsoCm: m.torsoCm,
          sleeveCm: m.sleeveCm,
          appearance: { skinTone, build },
          confidence: est.confidence,
          notes: ['Measurements estimated on your device from the photo — nothing was uploaded.', ...est.notes],
          source: 'photo',
        }
        setProfile(p)
        initOutfit(p)
        setMode('studio')
      } else {
        const h = height ? Number(height) : 175
        const p = manualProfile(h, manualBuild, skinTone)
        p.notes = ['No full body was detected in the photo, so sizing uses your height and body type.', ...p.notes]
        setProfile(p)
        initOutfit(p)
        setMode('studio')
        setError('We could not read a full body from that photo — stand full-length in frame for a closer match. Using your height and body type for now.')
      }
    } catch {
      setError('That image could not be processed. Try another photo, or build your avatar manually below.')
      setMode('upload')
    } finally {
      setBusy(false)
    }
  }

  function buildManual() {
    const h = height ? Number(height) : 0
    if (!h || h < 120 || h > 220) {
      setError('Enter a height between 120 and 220 cm.')
      return
    }
    setError('')
    const p = manualProfile(h, manualBuild, DEFAULT_SKIN)
    setProfile(p)
    initOutfit(p)
    setMode('studio')
  }

  /** A manual edit: the slot becomes the rider's own pick, and a pending Undo
   *  of an earlier action no longer applies. */
  function touched(slot: Slot, own: boolean) {
    if (own) markExplicit([slot])
    else unmarkExplicit([slot])
    setUndo(null)
    setActionMsg((m) => (m?.undo ? null : m))
    setMatchReq(null)
  }

  function chooseProduct(slot: Slot, slug: string) {
    if (!slug) {
      setSelected((prev) => {
        const next = { ...prev }
        delete next[slot]
        return next
      })
      touched(slot, false)
      if (focusSlot === slot) setFocusSlot(null)
      return
    }
    const item = wardrobe[slot].find((i) => i.slug === slug)
    if (!item || !profile) return
    setSelected((prev) => ({
      ...prev,
      [slot]: wornFrom(item, item.colors[0], pickSize(idealSizeFor(slot, profile), item.sizes)),
    }))
    touched(slot, true)
    setFocusSlot(slot)
    requestView(SLOT_VIEW[slot]) // auto-focus the piece that changed
  }
  function setColor(slot: Slot, c: ColorOption) {
    setSelected((prev) =>
      prev[slot] ? { ...prev, [slot]: { ...prev[slot]!, color: c.hex, colorName: c.name, accent: c.accent, twoTone: c.twoTone } } : prev,
    )
    touched(slot, true)
    setFocusSlot(slot)
    requestView(SLOT_VIEW[slot])
  }
  /** Wear a suggested product + colourway (a manual choice). */
  function wearPick(slot: Slot, pick: Pick) {
    if (!profile) return
    setSelected((prev) => ({ ...prev, [slot]: wornFrom(pick.item, pick.color, pickSize(idealSizeFor(slot, profile), pick.item.sizes)) }))
    touched(slot, true)
    requestView(SLOT_VIEW[slot])
  }

  /** The pieces of a ready-made look that this wardrobe carries. */
  function lookPieces(look: ReadyLook) {
    return (Object.keys(look.pieces) as Slot[]).flatMap((slot) => {
      const piece = look.pieces[slot]!
      const item = wardrobe[slot].find((i) => i.slug === piece.slug)
      if (!item) return []
      const color = (piece.color && item.colors.find((c) => c.name === piece.color)) || item.colors[0]
      return color ? [{ slot, item, color }] : []
    })
  }
  function applyLook(look: ReadyLook) {
    if (!profile) return
    const pieces = lookPieces(look)
    if (!pieces.length) return
    const next: Selected = {}
    for (const { slot, item, color } of pieces) next[slot] = wornFrom(item, color, pickSize(idealSizeFor(slot, profile), item.sizes))
    setSelected((prev) => ({ ...prev, ...next })) // only the look's slots change
    unmarkExplicit(Object.keys(next) as Slot[]) // a ready-made look is not the rider's own pick
    requestView('full')
  }
  function setSize(slot: Slot, size: string) {
    setSelected((prev) => (prev[slot] ? { ...prev, [slot]: { ...prev[slot]!, size } } : prev))
    touched(slot, true)
  }

  // --- Outfit intelligence (recommend.ts) ------------------------------------
  /** The worn outfit as wardrobe picks (product + colourway per slot). */
  const draft: Draft = useMemo(() => {
    const d: Draft = {}
    for (const slot of SLOT_ORDER) {
      const w = selected[slot]
      const item = w && wardrobe[slot].find((i) => i.slug === w.slug)
      if (item) d[slot] = { item, color: item.colors.find((c) => c.name === w!.colorName) ?? item.colors[0] }
    }
    return d
  }, [selected, wardrobe])

  /** Apply an action's plan: only its slots change; they become auto picks. */
  function applyPlan(plan: Plan) {
    const slots = Object.keys(plan.picks) as Slot[]
    const skipped = plan.skipped.length ? ` Skipped: ${plan.skipped.map((s) => s.reason).join('; ')}.` : ''
    setMatchReq(null)
    if (!plan.ok || !slots.length || !profile) {
      setActionMsg({ text: plan.message + skipped, tone: plan.ok ? 'ok' : 'error', undo: false })
      return
    }
    setUndo({ selected, explicit })
    setSelected((prev) => {
      const next = { ...prev }
      for (const s of slots) {
        const { item, color } = plan.picks[s]!
        const size = prev[s]?.slug === item.slug ? prev[s]!.size : pickSize(idealSizeFor(s, profile), item.sizes)
        next[s] = wornFrom(item, color, size)
      }
      return next
    })
    unmarkExplicit(slots)
    setActionMsg({ text: plan.message + skipped, tone: 'ok', undo: true })
    requestView('full')
  }
  function undoAction() {
    if (!undo) return
    setSelected(undo.selected)
    setExplicit(undo.explicit)
    setUndo(null)
    setActionMsg({ text: 'Undone — your previous outfit is back.', tone: 'ok', undo: false })
  }
  function runPreset(key: PresetKey) {
    if (key === 'black') applyPlan(allBlack(wardrobe, draft))
    else if (key === 'brand') applyPlan(sameBrand(wardrobe, draft))
    else if (key === 'random') applyPlan(randomOutfit(wardrobe, draft))
    else applyPlan(styleOutfit(wardrobe, draft, key))
  }
  const matchPreview: MatchPreview | null = useMemo(() => {
    if (!matchReq || !draft[matchReq.anchor]) return null
    const lockedOthers = explicit.filter((s) => s !== matchReq.anchor && draft[s])
    const plan = matchTo(wardrobe, draft, matchReq.anchor, matchReq.includeLocked ? [] : lockedOthers)
    return { anchor: matchReq.anchor, plan, lockedOthers, includeLocked: matchReq.includeLocked }
  }, [matchReq, draft, explicit, wardrobe])

  async function shareLook() {
    const pieces = SLOT_ORDER.filter((s) => selected[s]).map((s) => ({ slug: selected[s]!.slug, colorName: selected[s]!.colorName, size: selected[s]!.size }))
    if (!pieces.length) return
    const url = lookShareUrl(pieces)
    setShareState({ status: (await copyText(url)) ? 'copied' : 'manual', url })
  }

  function reset() {
    setProfile(null)
    setSelected({})
    setPrevious(null)
    setAutoRotate(false)
    setView((v) => ({ name: 'full', nonce: v.nonce + 1 }))
    setActiveView('full')
    setAlternates({})
    setNotices([])
    setExplicit([])
    setUndo(null)
    setActionMsg(null)
    setMatchReq(null)
    setFocusSlot(null)
    setShareState(null)
    setSavedSource(null)
    setMode('upload')
    setError('')
  }

  const backProduct = backSlug ? getProduct(backSlug) : undefined
  const backLink = backProduct && (
    <Link to={`/product/${backProduct.slug}`} className="text-sm font-bold text-muted-foreground hover:text-foreground">
      ← Back to {backProduct.name}
    </Link>
  )
  const noticeList = notices.length > 0 && (
    <ul className="flex flex-col gap-2">
      {notices.map((n) => (
        <li key={n.id} role="status" className="flex items-start gap-3 border border-border bg-card p-3 text-xs text-muted-foreground">
          <span className="flex-1">
            {n.text}
            {n.link && (
              <>
                {' '}
                <Link to={n.link.to} className="text-primary underline underline-offset-2">
                  {n.link.label}
                </Link>
              </>
            )}
          </span>
          <button type="button" onClick={() => dismissNotice(n.id)} aria-label="Dismiss" className="hover:text-foreground">
            ✕
          </button>
        </li>
      ))}
    </ul>
  )

  // ---------------------------------------------------------------- UPLOAD ---
  if (mode !== 'studio') {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        {backLink && <div>{backLink}</div>}
        {noticeList}
        <div className="border border-border bg-card p-6 sm:p-8">
          <h2 className="font-heading text-xl font-bold">Build your avatar</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Upload a clear, front-facing full-body photo (or use your webcam). Your device reads your proportions and skin
            tone to build a 3D stand-in of you — <span className="text-foreground">nothing you capture leaves your
            browser</span>. Then dress it in real gear from the shop and see which size each piece likely needs and how it looks.
          </p>

          <label className="mt-6 block text-sm font-medium">
            Your height (cm) — improves sizing
            <input value={height} onChange={(e) => setHeight(e.target.value)} inputMode="numeric" placeholder="178" className="field" />
          </label>

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onPhoto(f)
              e.target.value = ''
            }}
          />

          {error && (
            <p role="alert" className="mt-5 border border-destructive p-3 text-sm text-destructive">
              {error}
            </p>
          )}

          {camOpen && (
            <div className="mt-6 border border-border bg-background p-3">
              <div className="relative overflow-hidden bg-black">
                {/* Mirror the preview so it reads like a mirror; the captured frame is un-mirrored. */}
                <video ref={videoRef} playsInline muted className="mx-auto block max-h-[46vh] w-full -scale-x-100 object-contain" />
                {!camReady && (
                  <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Starting camera…</p>
                )}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Stand back so your <span className="text-foreground">full body</span> is in frame, then capture. The frame
                is read on your device and discarded — nothing is uploaded or saved.
              </p>
              <div className="mt-3 flex items-center gap-3">
                <button type="button" onClick={captureFrame} disabled={!camReady} className="btn-primary disabled:opacity-50">
                  Capture
                </button>
                <button type="button" onClick={stopCamera} className="btn-secondary">
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy || mode === 'analyzing' || camOpen} className="btn-primary disabled:opacity-50">
              {mode === 'analyzing' ? 'Analyzing photo…' : 'Upload a photo'}
            </button>
            <button type="button" onClick={openCamera} disabled={busy || mode === 'analyzing' || camOpen} className="btn-secondary disabled:opacity-50">
              Use webcam
            </button>
            <span className="text-xs text-muted-foreground">or</span>
            <select value={manualBuild} onChange={(e) => setManualBuild(e.target.value as Build)} className="field !mt-0 w-auto" aria-label="Body type">
              {BUILDS.map((b) => (
                <option key={b} value={b}>
                  {BUILD_LABEL[b]} build
                </option>
              ))}
            </select>
            <button type="button" onClick={buildManual} disabled={busy} className="btn-secondary disabled:opacity-50">
              Build manually
            </button>
          </div>

          <p className="mt-5 text-xs leading-5 text-muted-foreground">
            On-device only: pose and colour are read in your browser with MediaPipe; no image is stored or sent. The
            avatar is a proportional stand-in, not a biometric likeness.
          </p>
        </div>
      </div>
    )
  }

  // ---------------------------------------------------------------- STUDIO ---
  const p = profile!
  const a = assessment!
  const summaryRows: SummaryRow[] = SLOT_ORDER.flatMap((slot) => {
    const w = selected[slot]
    return w ? [{ slot, slug: w.slug, name: w.name, image: w.image, colorName: w.colorName, size: w.size }] : []
  })
  const altSlots = (Object.keys(alternates) as Slot[]).filter((s) => (alternates[s]?.length ?? 0) > 1)
  const explanation = explainOutfit(draft, a)
  const emptySlots = FILL_ORDER.filter((s) => wardrobe[s].length > 0 && !selected[s])
  const filterCtx = { cart: new Set(cart.map((l) => l.slug)), wishlist: new Set(wishlist) }
  const brandOptions = [...new Set(SLOT_ORDER.flatMap((s) => wardrobe[s].map((i) => i.brand)))].sort((x, y) => x.localeCompare(y))
  const colorOptions = [...new Set(SLOT_ORDER.flatMap((s) => wardrobe[s].flatMap((i) => i.colors.flatMap((c) => colorTokens(c.name)))))].sort()
  const suggestions = focusSlot && selected[focusSlot] ? goesWellWith(wardrobe, draft, focusSlot) : []
  const setF = (patch: Partial<GearFilter>) => setFilter((f) => ({ ...f, ...patch }))
  return (
    <div className="flex flex-col gap-4">
      {backLink && <div>{backLink}</div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* Stage */}
        <section
          ref={stageRef}
          aria-label="3D fitting room stage"
          className="technical-grid relative h-[66vh] min-h-[500px] overflow-hidden border border-border bg-background [&:fullscreen]:h-full [&:fullscreen]:min-h-0 [&:fullscreen]:border-0"
        >
          <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted-foreground">Rendering studio…</div>}>
            <AvatarModel
              skinTone={p.appearance.skinTone}
              scale={scale}
              worn={worn}
              morphs={morphs}
              pose={pose}
              idle={idle}
              view={view}
              autoRotate={autoRotate}
              onUserInteract={onUserInteract}
              apiRef={stageApi}
            />
          </Suspense>

          {/* Pose + animation controls */}
          <div className="absolute bottom-[60px] left-3 flex flex-wrap items-center gap-2 sm:left-5">
            {([
              ['relaxed', 'Relaxed'],
              ['open', 'Open'],
              ['raised', 'Raised'],
            ] as const).map(([p2, label]) => (
              <button
                key={p2}
                type="button"
                onClick={() => setPose(p2)}
                aria-pressed={pose === p2}
                className="border px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider transition-colors"
                style={{
                  borderColor: pose === p2 ? 'var(--color-primary)' : 'var(--color-border)',
                  color: pose === p2 ? 'var(--color-primary)' : 'var(--color-muted-foreground)',
                  background: pose === p2 ? 'color-mix(in srgb, var(--color-primary) 10%, transparent)' : 'rgba(0,0,0,0.3)',
                }}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setIdle((v) => !v)}
              aria-pressed={idle}
              title="Toggle idle breathing animation"
              className="border border-border px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
              style={{ background: 'rgba(0,0,0,0.3)' }}
            >
              {idle ? '❚❚ Idle' : '▶ Idle'}
            </button>
          </div>


          <div className="pointer-events-none absolute left-5 top-5">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">Outfit grade</p>
            <div className="mt-1 flex items-end gap-3">
              <span className="font-heading text-6xl font-black leading-none" style={{ color: GRADE_COLOR[a.grade] }}>
                {a.overall}
              </span>
              <span className="mb-1 grid size-9 place-items-center border-2 font-heading text-lg font-black" style={{ borderColor: GRADE_COLOR[a.grade], color: GRADE_COLOR[a.grade] }}>
                {a.grade}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              Size est. {a.fitScore} · Look {a.lookScore}
            </p>
          </div>

          {/* Stage tools (top-right) */}
          <div className="absolute right-3 top-3 sm:right-5 sm:top-5">
            <StageToolbar
              autoRotate={autoRotate}
              onAutoRotate={() => setAutoRotate((v) => !v)}
              canCompare={!!previous}
              comparing={comparing}
              onCompare={(on) => setComparing(on && !!previous)}
              onSnapshot={() => void downloadImage()}
              snapping={snapping}
              fullscreenSupported={canFullscreen}
              fullscreen={isFullscreen}
              onFullscreen={toggleFullscreen}
              onHelp={() => setCoach(0)}
            />
          </div>

          {comparing && (
            <p
              role="status"
              className="pointer-events-none absolute bottom-[100px] left-1/2 -translate-x-1/2 border border-primary bg-black/60 px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest text-primary"
            >
              Previous outfit
            </p>
          )}

          <div className="pointer-events-none absolute right-5 top-[68px] hidden text-right font-mono text-[10px] uppercase tracking-widest text-muted-foreground sm:block">
            <p>Your avatar</p>
            <p className="mt-1 flex items-center justify-end gap-1.5">
              <span className="inline-block size-2.5 border border-border" style={{ background: p.appearance.skinTone }} />
              {BUILD_LABEL[p.appearance.build]} · {p.heightCm} cm
            </p>
            <p className="mt-0.5">{p.source === 'photo' ? `Photo match ${Math.round(p.confidence * 100)}%` : 'Manual build'}</p>
          </div>

          <p className="pointer-events-none absolute bottom-[66px] right-5 hidden font-mono text-[10px] uppercase tracking-widest text-muted-foreground sm:block">
            Drag to rotate
          </p>

          <ViewBar active={activeView} onView={requestView} />
        </section>

        {/* Controls + verdict */}
        <aside className="flex flex-col gap-5">
          {/* First in the sidebar: on small screens this sits directly under the stage. */}
          <div ref={summaryRef}>
            <OutfitSummary rows={summaryRows} onRemove={(slot) => chooseProduct(slot, '')} />
          </div>

          {noticeList}

          {altSlots.map((slot) => (
            <div key={slot} className="border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium">Your cart has {alternates[slot]!.length} {SLOT_LABEL[slot].toLowerCase()} options — wearing one:</p>
                <button
                  type="button"
                  aria-label="Dismiss"
                  onClick={() => setAlternates((prev) => ({ ...prev, [slot]: undefined }))}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  ✕
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {alternates[slot]!.map((req) => {
                  const item = findWardrobeItem(wardrobe, req.slug)
                  if (!item) return null
                  const on = selected[slot]?.slug === req.slug
                  return (
                    <button
                      key={req.slug}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        setSelected((prev) => ({ ...prev, ...fromResolved(resolveRequests(wardrobe, p, [req]).pieces) }))
                        touched(slot, true)
                        requestView(SLOT_VIEW[slot])
                      }}
                      className="border px-2.5 py-1 text-left text-xs"
                      style={{ borderColor: on ? 'var(--color-primary)' : 'var(--color-border)', color: on ? 'var(--color-primary)' : undefined }}
                    >
                      {item.name}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}

          {error && (
            <p role="status" className="border border-border bg-card p-3 text-xs text-muted-foreground">
              {error}
            </p>
          )}


          <div className="border border-border bg-card p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-heading text-lg font-bold">The verdict</h2>
              <span className="font-mono text-xs" style={{ color: GRADE_COLOR[a.grade] }}>
                Grade {a.grade}
              </span>
            </div>
            <p className="mt-2 text-sm leading-6">{a.verdictLine}</p>
            <ul className="mt-4 flex flex-col gap-3">
              {explanation.parts.map((part) => (
                <li key={part.key} className="flex gap-2.5">
                  <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: TONE_COLOR[part.tone] }} />
                  <div className="min-w-0 text-xs leading-5">
                    <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                      {part.title}
                      {part.key === 'size' && <span className="ml-1 normal-case tracking-normal">(estimate)</span>}
                    </p>
                    <p className="text-sm leading-5">{part.text}</p>
                    {part.detail?.map((d) => (
                      <p key={d} className="text-muted-foreground">
                        {d}
                      </p>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-4 border-t border-border pt-3 font-mono text-[11px] text-muted-foreground">
              Overall {a.overall} · Size estimate {a.fitScore} · Look {a.lookScore}
            </p>
          </div>

          <StyleAssistant
            hasHelmet={!!selected.helmet}
            hasJacket={!!selected.jacket}
            emptySlots={emptySlots}
            onComplete={() => applyPlan(completeOutfit(wardrobe, draft))}
            onMatch={(anchor) => {
              setActionMsg(null)
              setMatchReq({ anchor, includeLocked: false })
            }}
            preview={matchPreview}
            onPreviewIncludeLocked={(on) => setMatchReq((m) => (m ? { ...m, includeLocked: on } : m))}
            onPreviewApply={() => matchPreview && applyPlan(matchPreview.plan)}
            onPreviewCancel={() => setMatchReq(null)}
            onPreset={runPreset}
            onBudget={(n) => applyPlan(budgetOutfit(wardrobe, draft, explicit, n))}
            message={actionMsg}
            onUndo={undoAction}
          />

          {/* Ready-made reference outfits */}
          {READY_LOOKS.some((l) => lookPieces(l).length > 0) && (
            <div className="border border-border bg-card p-5">
              <h2 className="font-heading text-lg font-bold">Ready-made looks</h2>
              <p className="mt-1 text-xs text-muted-foreground">One tap dresses helmet, jacket, trousers and boots — your gloves stay on.</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {READY_LOOKS.map((look) => {
                  const pieces = lookPieces(look)
                  if (!pieces.length) return null
                  const on = pieces.every(({ slot, item, color }) => selected[slot]?.slug === item.slug && selected[slot]?.colorName === color.name)
                  return (
                    <button
                      key={look.id}
                      type="button"
                      onClick={() => applyLook(look)}
                      aria-pressed={on}
                      title={pieces.map((x) => x.item.name).join(' · ')}
                      className="flex flex-col items-start gap-2 border p-2.5 text-left text-xs transition-colors hover:border-foreground/50"
                      style={{ borderColor: on ? 'var(--color-primary)' : 'var(--color-border)', color: on ? 'var(--color-primary)' : undefined }}
                    >
                      <span className="font-medium">{look.name}</span>
                      <span aria-hidden className="flex gap-1">
                        {pieces.map(({ slot, color }) => (
                          <span
                            key={slot}
                            className="size-3.5 border border-border"
                            style={{ background: color.twoTone ? `linear-gradient(135deg, ${color.hex} 50%, ${color.accent} 50%)` : color.hex }}
                          />
                        ))}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Real-catalog wardrobe */}
          <div ref={wardrobeCardRef} className="border border-border bg-card p-5">
            <h2 className="font-heading text-lg font-bold">Try on shop gear</h2>
            <p className="mt-1 text-xs text-muted-foreground">Pick real products — the avatar wears each in your chosen colour and size.</p>

            {/* Discovery: search + filters narrow every slot's list below. */}
            <div className="mt-3">
              <label htmlFor="fr-gear-search" className="sr-only">
                Search gear
              </label>
              <div className="flex gap-2">
                <input
                  id="fr-gear-search"
                  type="search"
                  value={filter.q}
                  onChange={(e) => setF({ q: e.target.value })}
                  placeholder="Search name or brand"
                  className="field !mt-0 !min-h-10 flex-1"
                />
                <button
                  type="button"
                  onClick={() => setFiltersOpen((v) => !v)}
                  aria-expanded={filtersOpen}
                  aria-controls="fr-gear-filters"
                  className="btn-secondary !min-h-10 px-3 text-xs"
                >
                  Filters{filterActive({ ...filter, q: '' }) ? ' •' : ''}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {([
                  ['inCart', 'In my cart'],
                  ['wishlist', 'Wishlist'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={filter[key]}
                    onClick={() => setF({ [key]: !filter[key] })}
                    className="border px-2.5 py-1 text-xs"
                    style={{ borderColor: filter[key] ? 'var(--color-primary)' : 'var(--color-border)', color: filter[key] ? 'var(--color-primary)' : undefined }}
                  >
                    {label}
                  </button>
                ))}
                {filterActive(filter) && (
                  <button type="button" onClick={() => setFilter(EMPTY_FILTER)} className="ml-auto text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
                    Clear filters
                  </button>
                )}
              </div>
              {filtersOpen && (
                <div id="fr-gear-filters" className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <label className="flex flex-col gap-1">
                    Brand
                    <select value={filter.brand} onChange={(e) => setF({ brand: e.target.value })} className="field !mt-0 !min-h-9 text-sm">
                      <option value="">Any brand</option>
                      {brandOptions.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    Colour
                    <select value={filter.color} onChange={(e) => setF({ color: e.target.value })} className="field !mt-0 !min-h-9 text-sm">
                      <option value="">Any colour</option>
                      {colorOptions.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="col-span-2 flex flex-col gap-1">
                    Max price per item (EGP)
                    <input
                      value={filter.maxPrice ?? ''}
                      onChange={(e) => {
                        const n = Number(e.target.value.replace(/[^\d]/g, ''))
                        setF({ maxPrice: n > 0 ? n : null })
                      }}
                      inputMode="numeric"
                      placeholder="Any"
                      className="field !mt-0 !min-h-9 text-sm"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-col gap-5">
              {SLOT_ORDER.map((slot) => {
                const items = wardrobe[slot]
                if (!items.length) return null
                const sel = selected[slot]
                const item = sel ? items.find((i) => i.slug === sel.slug) : undefined
                const fit = a.pieces.find((pp) => pp.slot === slot)
                const sizeOptions = item ? item.sizes.filter((s) => engineSize(s) !== null) : []
                const filtering = filterActive(filter)
                const matching = filtering ? items.filter((i) => matchesFilter(i, filter, filterCtx)) : items
                // The worn product always stays in its list, even when filtered out.
                const visible = item && !matching.includes(item) ? [item, ...matching] : matching
                return (
                  <div key={slot}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {SLOT_LABEL[slot]}
                        {sel && explicit.includes(slot) && (
                          <span
                            className="border border-border px-1.5 py-px font-mono text-[9px] uppercase tracking-wider text-muted-foreground"
                            title="You chose this — Complete, Match and Budget won't change it"
                          >
                            Your pick
                          </span>
                        )}
                        {filtering && (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {matching.length}/{items.length}
                          </span>
                        )}
                      </span>
                      {sel && fit && (
                        <span className="font-mono text-[11px] uppercase tracking-wider" style={{ color: VERDICT_COLOR[fit.verdict] }}>
                          {VERDICT_LABEL[fit.verdict]}
                          {fit.idealSize !== fit.chosenSize ? ` · est. ${inProductSizes(fit.idealSize, item?.sizes ?? [])}` : ''}
                        </span>
                      )}
                    </div>

                    <select
                      value={sel?.slug ?? ''}
                      onChange={(e) => chooseProduct(slot, e.target.value)}
                      className="field !mt-2"
                      aria-label={`${SLOT_LABEL[slot]} product`}
                    >
                      <option value="">— None —</option>
                      {visible.map((i) => (
                        <option key={i.slug} value={i.slug}>
                          {i.brand} — {i.name.replace(`${i.brand} `, '')} · {formatPrice(metaOf(i).price)}
                        </option>
                      ))}
                    </select>
                    {filtering && matching.length === 0 && (
                      <p className="mt-1 text-[11px] text-muted-foreground">No {SLOT_LABEL[slot].toLowerCase()} match the filters.</p>
                    )}

                    {item && sel && (
                      <div className="mt-2 flex items-center gap-3">
                        <Link to={`/product/${item.slug}`} className="shrink-0" title={`View ${item.name}`}>
                          <img src={item.image} alt="" className="size-12 border border-border object-cover" loading="lazy" />
                        </Link>
                        <div className="flex flex-1 flex-wrap items-center gap-1.5">
                          {item.colors.map((c) => {
                            const on = sel.colorName === c.name
                            return (
                              <button
                                key={c.name}
                                type="button"
                                onClick={() => setColor(slot, c)}
                                title={c.name}
                                aria-label={c.name}
                                aria-pressed={on}
                                className="size-5 rounded-sm border-2"
                                style={{
                                  background: swatchBg(c),
                                  borderColor: on ? 'var(--color-primary)' : 'var(--color-border)',
                                }}
                              />
                            )
                          })}
                          {sizeOptions.length > 0 && (
                            <select
                              value={sel.size}
                              onChange={(e) => setSize(slot, e.target.value)}
                              className="ml-auto border border-border bg-background px-2 py-1 text-xs"
                              aria-label={`${SLOT_LABEL[slot]} size`}
                            >
                              {sizeOptions.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    )}
                    {sel && slot === 'back' && sel.wear.slot === 'back' && sel.wear.style !== 'knee' && selected.jacket && (
                      <p className="mt-1.5 text-[11px] text-muted-foreground">
                        Worn under your jacket, as in real life — take the jacket off to see it.
                      </p>
                    )}
                    {focusSlot === slot && suggestions.length > 0 && (
                      <div className="mt-3 border-l-2 border-primary/60 pl-3">
                        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Goes well with</p>
                        <ul className="mt-1.5 flex flex-col gap-1.5">
                          {suggestions.map((sg) => (
                            <li key={sg.slot}>
                              <button
                                type="button"
                                onClick={() => wearPick(sg.slot, sg.pick)}
                                title={`Wear ${sg.pick.item.name} in ${sg.pick.color.name}`}
                                className="flex w-full items-center gap-2 text-left text-xs hover:text-foreground"
                              >
                                <span aria-hidden className="size-3.5 shrink-0 border border-border" style={{ background: swatchBg(sg.pick.color) }} />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate">
                                    <span className="text-muted-foreground">{SLOT_LABEL[sg.slot]}:</span> {sg.pick.item.name} · {sg.pick.color.name}
                                  </span>
                                  <span className="block truncate text-[11px] text-muted-foreground">{sg.reason}</span>
                                </span>
                                <span className="shrink-0 font-mono text-[11px]">{formatPrice(sg.price)}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {a.missing.length > 0 && (
            <div className="border border-border bg-card p-5">
              <h2 className="font-heading text-lg font-bold">Complete the look</h2>
              <ul className="mt-3 flex flex-wrap gap-2">
                {a.missing.map((s) => (
                  <li key={s} className="border border-border px-2.5 py-1 text-xs text-muted-foreground">
                    + {SLOT_LABEL[s]}
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => applyPlan(completeOutfit(wardrobe, draft))} className="btn-secondary mt-3 !min-h-10 px-3 text-xs">
                Complete my outfit
              </button>
            </div>
          )}

          <SaveOutfit
            measurements={{ heightCm: Math.round(p.heightCm), chestCm: Math.round(p.chestCm), waistCm: Math.round(p.waistCm), hipCm: Math.round(p.hipCm) }}
            items={SLOT_ORDER.filter((s) => selected[s]).map((s) => ({ slot: s, productSlug: selected[s]!.slug, colorName: selected[s]!.colorName, size: selected[s]!.size }))}
            source={savedSource}
            onSourceChange={setSavedSource}
          />

          <div className="border border-border bg-card p-5">
            <h2 className="font-heading text-lg font-bold">Share this look</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              The link holds only the products, colours and sizes — no measurements, photo or personal data. It opens on
              the other rider's own avatar.
            </p>
            <button type="button" onClick={() => void shareLook()} disabled={!summaryRows.length} className="btn-secondary mt-3 !min-h-10 px-3 text-xs disabled:opacity-50">
              Copy share link
            </button>
            {shareState?.status === 'copied' && (
              <p role="status" className="mt-2 text-xs text-muted-foreground">
                Link copied.
              </p>
            )}
            {shareState?.status === 'manual' && (
              <label className="mt-2 block text-xs text-muted-foreground">
                Copying isn't available here — copy the link yourself:
                <input readOnly value={shareState.url} onFocus={(e) => e.currentTarget.select()} className="field !mt-1 !min-h-9 text-xs" />
              </label>
            )}
          </div>

          <button type="button" onClick={reset} className="btn-secondary">
            Start over with a new photo
          </button>
        </aside>
      </div>
      {coach !== null && <CoachMarks step={coach} onStep={setCoach} onClose={closeCoach} targets={coachTargets} />}
    </div>
  )
}
