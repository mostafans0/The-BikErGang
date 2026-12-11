// Fitting-room stage camera: named views (full body, front/back/sides and
// per-garment close-ups) animated smoothly over OrbitControls, plus frame
// capture for "Download outfit image". Lives inside the r3f <Canvas>.
import { useEffect, useRef, type ComponentRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { Object3D } from 'three'

export type ViewName = 'full' | 'front' | 'back' | 'left' | 'right' | 'helmet' | 'jacket' | 'gloves' | 'trousers' | 'boots'
/** A view request. Bump `nonce` to (re)apply a view, even the same one. */
export type ViewRequest = { name: ViewName; nonce: number }
/** Imperative handle the fitting room uses to grab the rendered frame. */
export type StageApi = { capture: () => Promise<HTMLCanvasElement | null> }

export const CLOSE_UPS: ViewName[] = ['helmet', 'jacket', 'gloves', 'trousers', 'boots']
const isCloseUp = (v: ViewName) => CLOSE_UPS.includes(v)

type Controls = ComponentRef<typeof OrbitControls>
type Shot = {
  target: THREE.Vector3
  radius: number
  polar: number // from +Y (π/2 = level)
  azimuth: number // about +Y from +Z (camera in front); +π/2 = avatar's left side
  minDistance: number
  maxDistance: number
}

const FEET = -0.94 // world Y of the soles (GROUND −0.92 plus the scene group's −0.02)
const BASE_HEIGHT = 1.7 // avatar height at heightFactor 1 (TARGET_HEIGHT in AvatarModel)
const FULL_MIN_DISTANCE = 1.9
const FULL_MAX_DISTANCE = 5.5
const DURATION = 0.7 // s
const LEVEL = Math.PI * 0.5

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const reducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Screen space kept clear of the subject (fractions of the stage height),
 *  e.g. for the view bar and pose buttons overlaid along the bottom. */
export type Insets = { top: number; bottom: number }

type Frame = { fov: number; aspect: number; insets: Insets }

/** Distance and target height that fit a box of half-extents (halfW × halfH)
 *  centred at `cy` into the part of the view not covered by the insets. */
function fit(cy: number, halfH: number, halfW: number, f: Frame, margin: number) {
  const t = Math.tan(THREE.MathUtils.degToRad(f.fov) / 2)
  const usable = Math.max(0.3, 1 - f.insets.top - f.insets.bottom)
  const radius = margin * Math.max(halfH / (t * usable), halfW / (t * Math.max(f.aspect, 0.1)))
  // Shift the target so the box is centred in the usable band, not the frame.
  const ty = cy - (f.insets.bottom - f.insets.top) * radius * t
  return { radius, ty }
}

/** The camera shot for a view, from the avatar's height and the stage aspect. */
function shotFor(view: ViewName, heightFactor: number, f: Frame, bones: Record<string, Object3D>): Shot {
  const H = BASE_HEIGHT * heightFactor
  const at = (frac: number) => FEET + frac * H
  // Full body: the whole figure plus a little floor, arms included (hands found
  // from the live skeleton, so "Raised" arms are framed too).
  const hands = handSpan(bones)
  const fullHalfW = Math.max(0.42 * heightFactor, hands ? hands.halfW + 0.08 : 0)
  // Helmet adds ~6 cm on top, soles ~3 cm below.
  const full = fit(FEET + (H + 0.03) / 2, (H + 0.09) / 2, fullHalfW, f, 1.06)
  const fullMax = Math.max(FULL_MAX_DISTANCE, full.radius * 1.3)
  const fullShot = (azimuth: number): Shot => ({
    target: new THREE.Vector3(0, full.ty, 0),
    radius: full.radius,
    polar: LEVEL,
    azimuth,
    minDistance: Math.min(FULL_MIN_DISTANCE, full.radius),
    maxDistance: fullMax,
  })
  const close = (cy: number, halfH: number, halfW: number, azimuth: number, polar = LEVEL, cx = 0): Shot => {
    const { radius, ty } = fit(cy, halfH, halfW, f, 1.1)
    return {
      target: new THREE.Vector3(cx, ty, 0),
      radius,
      polar,
      azimuth,
      minDistance: Math.min(0.45, radius * 0.8),
      maxDistance: fullMax,
    }
  }
  switch (view) {
    case 'front':
    case 'full':
      return fullShot(0)
    case 'back':
      return fullShot(Math.PI)
    case 'left':
      return fullShot(Math.PI / 2)
    case 'right':
      return fullShot(-Math.PI / 2)
    case 'helmet':
      return close(at(0.935), 0.17 * H, 0.22, 0.38, Math.PI * 0.48)
    case 'jacket':
      return close(at(0.7), 0.19 * H, Math.max(0.36, hands ? Math.min(hands.halfW, 0.6) : 0), 0.32)
    case 'gloves': {
      if (hands) return close(hands.cy, Math.max(0.2, hands.halfH + 0.12), hands.halfW + 0.14, 0.2, LEVEL, hands.cx)
      return close(at(0.49), 0.14 * H, 0.42, 0.2)
    }
    case 'trousers':
      return close(at(0.29), 0.3 * H, 0.3, 0.3)
    case 'boots':
      return close(at(0.08), 0.13 * H, 0.3, 0.42, Math.PI * 0.41)
  }
}

const _h1 = new THREE.Vector3()
const _h2 = new THREE.Vector3()
function handSpan(bones: Record<string, Object3D>) {
  const l = bones.hand_L
  const r = bones.hand_R
  if (!l || !r) return null
  l.getWorldPosition(_h1)
  r.getWorldPosition(_h2)
  if (!Number.isFinite(_h1.x) || !Number.isFinite(_h2.x)) return null
  return {
    cx: (_h1.x + _h2.x) / 2,
    cy: (_h1.y + _h2.y) / 2,
    halfW: Math.abs(_h1.x - _h2.x) / 2,
    halfH: Math.abs(_h1.y - _h2.y) / 2,
  }
}

type Anim = {
  fromTarget: THREE.Vector3
  from: THREE.Spherical
  to: Shot
  t: number
  duration: number
}

/**
 * Drives the OrbitControls camera to named views. Manual orbiting always wins:
 * a drag / wheel / pinch cancels any running animation and auto-rotation.
 */
export function StageCameraController({
  controlsRef,
  view,
  heightFactor,
  bonesRef,
  autoRotate,
  insetPx = { top: 0, bottom: 0 },
  onUserInteract,
}: {
  controlsRef: RefObject<Controls | null>
  view: ViewRequest
  heightFactor: number
  bonesRef: RefObject<Record<string, Object3D>>
  autoRotate: boolean
  /** Stage pixels covered by overlaid UI, kept clear when framing a view. */
  insetPx?: { top: number; bottom: number }
  onUserInteract?: () => void
}) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const size = useThree((s) => s.size)
  const scene = useThree((s) => s.scene)
  const anim = useRef<Anim | null>(null)
  const applied = useRef(-1) // nonce of the last view applied
  const current = useRef<ViewName>(view.name)
  const userMoved = useRef(false) // orbited since the last view was applied
  const reduce = useRef(reducedMotion())
  const interactRef = useRef(onUserInteract)
  interactRef.current = onUserInteract

  const start = (name: ViewName, instant: boolean) => {
    const controls = controlsRef.current
    if (!controls) return false
    const h = Math.max(1, size.height)
    const frame: Frame = { fov: camera.fov, aspect: size.width / h, insets: { top: insetPx.top / h, bottom: insetPx.bottom / h } }
    const to = shotFor(name, heightFactor, frame, bonesRef.current ?? {})
    current.current = name
    userMoved.current = false
    if (instant || reduce.current) {
      anim.current = null
      place(controls, to.target, to.radius, to.polar, to.azimuth)
      controls.minDistance = to.minDistance
      controls.maxDistance = to.maxDistance
      return true
    }
    const offset = camera.position.clone().sub(controls.target)
    anim.current = { fromTarget: controls.target.clone(), from: new THREE.Spherical().setFromVector3(offset), to, t: 0, duration: DURATION }
    // Free the limits while flying (restored to the view's own at the end).
    controls.minDistance = 0.1
    controls.maxDistance = 100
    return true
  }

  const place = (controls: Controls, target: THREE.Vector3, radius: number, polar: number, azimuth: number) => {
    controls.target.copy(target)
    camera.position.setFromSpherical(new THREE.Spherical(radius, polar, azimuth)).add(target)
    camera.lookAt(target)
  }

  // Manual drag / wheel / pinch: cancel the flight and auto-rotation.
  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    const onStart = () => {
      userMoved.current = true
      const a = anim.current
      if (a) {
        anim.current = null
        const d = camera.position.distanceTo(controls.target)
        controls.minDistance = Math.min(a.to.minDistance, d)
        controls.maxDistance = Math.max(a.to.maxDistance, d)
      }
      interactRef.current?.()
    }
    controls.addEventListener('start', onStart)
    return () => controls.removeEventListener('start', onStart)
  }, [controlsRef, camera])

  // Stage resized (fullscreen, rotation, window): re-frame the current view
  // unless the user has orbited away from it since.
  const sizeKey = `${size.width}x${size.height}`
  const lastSize = useRef(sizeKey)
  useEffect(() => {
    if (lastSize.current === sizeKey) return
    lastSize.current = sizeKey
    if (applied.current >= 0 && !userMoved.current) start(current.current, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizeKey])

  useFrame((_, delta) => {
    const controls = controlsRef.current
    if (!controls) return
    if (view.nonce !== applied.current) {
      // The first view (mount / restore) is placed instantly; later ones fly.
      if (start(view.name, applied.current < 0)) applied.current = view.nonce
    }
    const a = anim.current
    if (a) {
      a.t = Math.min(1, a.t + Math.min(delta, 0.1) / a.duration)
      const e = easeInOutCubic(a.t)
      const target = a.fromTarget.clone().lerp(a.to.target, e)
      // Interpolate on the sphere (not a straight line) so front → back swings
      // around the avatar instead of passing through it.
      let dAz = a.to.azimuth - a.from.theta
      dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz))
      place(
        controls,
        target,
        THREE.MathUtils.lerp(a.from.radius, a.to.radius, e),
        THREE.MathUtils.lerp(a.from.phi, a.to.polar, e),
        a.from.theta + dAz * e,
      )
      if (a.t >= 1) {
        anim.current = null
        controls.minDistance = a.to.minDistance
        controls.maxDistance = a.to.maxDistance
      }
    }
    controls.autoRotate = autoRotate && !anim.current
    controls.autoRotateSpeed = 1.6
    // Keep the fog behind the avatar however far the camera sits (it was tuned
    // for the original 3.85 m camera: fog from 4.5 m to 10 m).
    const fog = scene.fog as THREE.Fog | null
    if (fog && 'near' in fog) {
      const dist = camera.position.distanceTo(controls.target)
      fog.near = Math.max(4.5, dist + 0.65)
      fog.far = fog.near + 5.5
    }
  })

  return null
}

/**
 * Captures the CURRENT frame (post-processing included). Runs at a priority
 * after the EffectComposer's render, i.e. in the same task that drew the frame,
 * so the drawing buffer is still intact without preserveDrawingBuffer.
 */
export function FrameCapture({ apiRef }: { apiRef: RefObject<StageApi | null> }) {
  const gl = useThree((s) => s.gl)
  const pending = useRef<((c: HTMLCanvasElement | null) => void)[]>([])
  useEffect(() => {
    const api: StageApi = {
      capture: () =>
        new Promise((resolve) => {
          pending.current.push(resolve)
        }),
    }
    ;(apiRef as { current: StageApi | null }).current = api
    return () => {
      if ((apiRef as { current: StageApi | null }).current === api) (apiRef as { current: StageApi | null }).current = null
      pending.current.splice(0).forEach((r) => r(null))
    }
  }, [apiRef])
  useFrame(() => {
    if (!pending.current.length) return
    const src = gl.domElement
    let out: HTMLCanvasElement | null = document.createElement('canvas')
    out.width = src.width
    out.height = src.height
    const ctx = out.getContext('2d')
    if (ctx) ctx.drawImage(src, 0, 0)
    else out = null
    pending.current.splice(0).forEach((r) => r(out))
  }, 2)
  return null
}

export { isCloseUp }
