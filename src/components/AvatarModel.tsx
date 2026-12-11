import { Component, Suspense, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { ContactShadows, Environment, OrbitControls, useGLTF } from '@react-three/drei'
import { Bloom, EffectComposer, N8AO, SMAA, Vignette } from '@react-three/postprocessing'
import * as THREE from 'three'
import type { Object3D, SkinnedMesh } from 'three'
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import type { Slot } from '@/features/fitting-room/types'
import { shapeKey, type ColorScheme, type Finish, type WearSpec } from '@/features/fitting-room/wearable'
import { gearMaterial, roleOf, type FoldZone } from '@/components/gear/look'
import { foldZones } from '@/components/gear/folds'
import { shapeGarment } from '@/components/gear/shape'
import { buildBootDetails, buildBootsFromModel, buildHelmet, buildHelmetFromModel, buildProtection, isRigidModel, probeBody, type WearMeta } from '@/components/gear/rigid'
import { ensureClearance, fitToBody, JACKET_FIT } from '@/components/gear/fit'
import { buildJacketFromModel, buildPantsFromModel } from '@/components/gear/soft'
import { FrameCapture, StageCameraController, type StageApi, type ViewRequest } from '@/components/StageCamera'

const AVATAR_URL = '/models/avatar.glb' // rigged MB-Lab human (skeleton + chest/waist/hip morphs)
const TARGET_HEIGHT = 1.7

// Real 3D garments, each a skinned mesh authored on the SAME skeleton as the
// avatar (same bone names + the morph_chest/waist/hips blend shapes). We
// retarget them onto the body's live skeleton, so they pose and morph with it.
const GEAR_GLB: Partial<Record<Slot, string>> = {
  jacket: '/models/gear-jacket.glb',
  gloves: '/models/gear-gloves.glb',
  pants: '/models/gear-pants.glb',
  boots: '/models/gear-boots.glb',
}
const GEAR_GLB_ENTRIES = Object.entries(GEAR_GLB) as [Slot, string][]
const GEAR_GLB_URLS = GEAR_GLB_ENTRIES.map(([, url]) => url)

// Outward normal inflation per slot (local units). The body sits inside the
// cloth so bare skin never pokes through, and the layering order (jacket >
// pants > gloves/boots) makes the outer garment envelop the inner one where
// they meet at the waist, so the two garments don't intersect each other.
const SLOT_INFLATE: Partial<Record<Slot, number>> = {
  jacket: 0.01,
  back: 0.004, // armoured shirt / body-armour vest: under the jacket layer
  pants: 0.005,
  gloves: 0.004,
  boots: 0.004,
}

// Skinned garments, outermost last. 'back' is only skinned for the vest-type
// protection (armoured shirt / body armour), which uses the jacket template.
const GARMENT_SLOTS: Slot[] = ['back', 'pants', 'boots', 'jacket', 'gloves']
function templateSlot(slot: Slot, spec?: WearSpec): Slot | null {
  if (slot === 'back') return spec?.slot === 'back' && (spec.style === 'body' || spec.style === 'shirt') ? 'jacket' : null
  return GEAR_GLB[slot] ? slot : null
}

// --- Dedicated per-product models (realism upgrade path) --------------------
// A product can ship its own rigged model at /models/wear/<slug>.glb (authored
// on the avatar skeleton, real materials). Slugs listed in
// /models/wear/index.json are loaded and used INSTEAD of the parametric
// template — no code change needed per product.
// index.json entries are a slug, or { slug, yaw, pitch, scale, offset } for
// models that need placing (helmets generated from a product photo).
let wearIndex: Promise<Map<string, WearMeta>> | null = null
function loadWearIndex(): Promise<Map<string, WearMeta>> {
  if (!wearIndex) {
    wearIndex = fetch('/models/wear/index.json')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) => {
        const m = new Map<string, WearMeta>()
        if (Array.isArray(list)) {
          for (const e of list) {
            if (typeof e === 'string') m.set(e, {})
            else if (e && typeof e === 'object' && typeof (e as { slug?: unknown }).slug === 'string') m.set((e as { slug: string }).slug, e as WearMeta)
          }
        }
        return m
      })
      .catch(() => new Map<string, WearMeta>())
  }
  return wearIndex
}
// Wear models are Draco-compressed (about 8x smaller). The decoder is three's
// own, served from /draco/ (public/draco) — no third-party CDN.
let wearGltfLoader: GLTFLoader | null = null
function wearLoader(): GLTFLoader {
  if (!wearGltfLoader) {
    const draco = new DRACOLoader()
    draco.setDecoderPath('/draco/')
    wearGltfLoader = new GLTFLoader()
    wearGltfLoader.setDRACOLoader(draco)
  }
  return wearGltfLoader
}
const customCache = new Map<string, Promise<Object3D>>()
function loadCustom(url: string): Promise<Object3D> {
  let p = customCache.get(url)
  if (!p) {
    p = wearLoader().loadAsync(url).then((g) => g.scene)
    customCache.set(url, p)
  }
  return p
}

export type AvatarScale = { x: number; y: number; z: number }
const INITIAL_VIEW: ViewRequest = { name: 'full', nonce: 0 }
// The fitting room overlays the view bar + pose buttons along the bottom of the stage.
const STAGE_INSETS = { top: 12, bottom: 104 }
export type Morphs = { chest: number; waist: number; hips: number }
export type WornItem = {
  color: string
  accent?: string
  twoTone?: boolean
  spec?: WearSpec
  slug?: string
  wearGlb?: string
  image?: string
  glb?: string
}
export type WornMap = Partial<Record<Slot, WornItem>>

const schemeOf = (w: WornItem): ColorScheme => ({ base: w.color, accent: w.accent ?? w.color, twoTone: !!w.twoTone })
// Vest-type protection is a fabric garment carrying the plates.
const vestFinish = (spec: WearSpec): Finish => (spec.slot === 'back' && spec.style === 'shirt' ? 'textile' : 'mesh')


// ------------------------------------------------------------------ bodies ---
class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function FallbackFigure({ skinTone }: { skinTone: string }) {
  return (
    <group>
      <mesh position={[0, 0.74, 0]} castShadow>
        <sphereGeometry args={[0.14, 32, 32]} />
        <meshPhysicalMaterial color={skinTone} roughness={0.7} clearcoat={0.1} />
      </mesh>
      <mesh position={[0, 0.28, 0]} castShadow>
        <capsuleGeometry args={[0.17, 0.9, 12, 24]} />
        <meshPhysicalMaterial color={skinTone} roughness={0.7} clearcoat={0.1} />
      </mesh>
    </group>
  )
}


// ------------------------------------------------------------------ scene ----
// --- Rigged human: realistic MB-Lab mesh, posed, measurement-morphed, breathing ---
const GROUND = -0.92
const WORLD_X = new THREE.Vector3(1, 0, 0)
const ANIM_BONES = [
  'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R',
  'thigh_L', 'thigh_R', 'calf_L', 'calf_R', 'foot_L', 'foot_R',
  // fingers (relaxed-hand curl, see handPose in driveFigure)
  ...(['L', 'R'] as const).flatMap((s) => [
    ...['index', 'middle', 'ring', 'pinky'].flatMap((f) => ['01', '02', '03'].map((g) => `${f}${g}_${s}`)),
    `thumb01_${s}`, `thumb02_${s}`, `thumb03_${s}`,
  ]),
]

// Relaxed-hand finger flexion in degrees per joint [knuckle, middle, tip].
// A resting hand is NOT a fist: fingers stay extended with a soft curve that
// cascades — each finger from index to pinky bends a little more, and the
// middle joint bends most. The thumb rests loosely alongside the index finger.
const FINGER_FLEX: Record<string, [number, number, number]> = {
  index: [12, 22, 10],
  middle: [16, 28, 12],
  ring: [20, 32, 14],
  pinky: [24, 36, 16],
  thumb: [4, 10, 12],
}

// Joint angles (radians). Arms: ua = abduction about Z (down to the sides),
// as = swing about X (forward/back), la = elbow. Legs: th = hip (thigh swing),
// ca = knee, ft = ankle — all about X.
export type PoseName = 'relaxed' | 'open' | 'raised'
type PoseAngles = {
  elL: number; elR: number // arm elevation from straight down (0 = at the side)
  laL: number; laR: number // elbow flexion
  thL: number; thR: number; caL: number; caR: number; ftL: number; ftR: number
}
const Z0 = { thL: 0, thR: 0, caL: 0, caR: 0, ftL: 0, ftR: 0 }
// Arms are AIMED (see armTargetDir): elevation 0 ≈ hanging at the side, π/2 ≈
// horizontal. Real standing posture has slightly flexed ("soft") knees.
const STATIC_POSES: Record<'relaxed' | 'open' | 'raised', PoseAngles> = {
  // Relaxed = weight on the left leg, right knee soft and slightly forward,
  // arms hanging a little differently — people never stand perfectly mirrored.
  relaxed: { elL: 0.1, elR: 0.13, laL: 0.12, laR: 0.2, thL: 0, thR: -0.075, caL: 0.03, caR: 0.15, ftL: 0, ftR: -0.075 },
  open: { elL: 0.62, elR: 0.62, laL: 0.15, laR: 0.15, ...Z0, caL: 0.05, caR: 0.05 },
  raised: { elL: 1.5, elR: 1.5, laL: 0.4, laR: 0.4, ...Z0, caL: 0.05, caR: 0.05 },
}
const POSE_BLEND_S = 0.4 // pose switch blend duration (s)
const POSE_KEYS: (keyof PoseAngles)[] = ['elL', 'elR', 'laL', 'laR', 'thL', 'thR', 'caL', 'caR', 'ftL', 'ftR']

// Static pose → target joint angles. Walk/run belong to baked mocap animation
// clips played via AnimationMixer (hand-coded gait was removed as unrealistic).
function poseAnglesAt(mode: PoseName): PoseAngles {
  return STATIC_POSES[mode]
}
const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// A posable figure (the body, or a garment): its bones by name, the bind
// rotations of the animated bones, and the mesh(es) that carry morph targets.
type Figure = {
  bones: Record<string, Object3D>
  rest: Record<string, THREE.Quaternion>
  armDir: Record<string, THREE.Vector3> // bind-pose world direction of each upperarm
  root: Object3D // the figure's root — defines the body's facing for posing
  morphMeshes: SkinnedMesh[]
  meshes: THREE.Mesh[]
}

// Bind-pose world direction of each upperarm (shoulder → elbow). Lets us AIM the
// arm at a target direction instead of rotating about a world axis — the latter
// is asymmetric on the mirrored L/R shoulder bones. Requires world matrices to
// be current, so callers updateMatrixWorld(true) first.
function captureArmDirs(bones: Record<string, Object3D>): Record<string, THREE.Vector3> {
  const out: Record<string, THREE.Vector3> = {}
  for (const side of ['L', 'R'] as const) {
    const up = bones[`upperarm_${side}`]
    const lo = bones[`lowerarm_${side}`]
    if (up && lo) {
      const a = new THREE.Vector3()
      const b = new THREE.Vector3()
      up.getWorldPosition(a)
      lo.getWorldPosition(b)
      const d = b.sub(a)
      if (d.lengthSq() > 1e-9) out[`upperarm_${side}`] = d.normalize()
    }
  }
  return out
}
// Target world direction for an arm at elevation `el` (radians from straight
// down): 0 = hanging at the side, π/2 = horizontal out, in the coronal (x/y)
// plane so left/right stay mirror-symmetric. Left arm splays +x, right arm −x.
function armTargetDir(side: 'L' | 'R', el: number): THREE.Vector3 {
  const s = side === 'L' ? 1 : -1
  return new THREE.Vector3(s * Math.sin(el), -Math.cos(el), 0)
}

// Walk a cloned GLB, make its meshes render reliably (no frustum culling — the
// garment GLBs ship without accessor bounds), give each its own material so we
// can tint it, and collect bones + bind rotations for posing.
//
// `inflate` pushes every garment vertex outward along its normal (in local
// units). This is the key anti-clip technique: it makes the cloth sit just
// OUTSIDE the body so bare skin never pokes through, and layering the amounts
// (jacket > pants) makes the outer layer envelop the inner one at the waist so
// the two garments don't intersect. SkeletonUtils.clone shares geometry buffers,
// so we clone each geometry first and never mutate the source GLB.
function inflatedGeometry(geo: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const g = geo.clone()
  if (!g.attributes.normal) g.computeVertexNormals()
  const pos = g.attributes.position as THREE.BufferAttribute
  const nor = g.attributes.normal as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(
      i,
      pos.getX(i) + nor.getX(i) * amount,
      pos.getY(i) + nor.getY(i) * amount,
      pos.getZ(i) + nor.getZ(i) * amount,
    )
  }
  pos.needsUpdate = true
  g.computeBoundingBox()
  g.computeBoundingSphere()
  return g
}
function prepFigure(clone: Object3D, inflate = 0): Figure {
  clone.updateMatrixWorld(true)
  const bones: Record<string, Object3D> = {}
  const morphMeshes: SkinnedMesh[] = []
  const meshes: THREE.Mesh[] = []
  clone.traverse((o: Object3D) => {
    if ((o as unknown as { isBone?: boolean }).isBone) bones[o.name] = o
    const m = o as SkinnedMesh
    if ((m as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh || (m as unknown as { isMesh?: boolean }).isMesh) {
      m.castShadow = true
      m.receiveShadow = true
      m.frustumCulled = false
      if (inflate > 0) m.geometry = inflatedGeometry(m.geometry, inflate)
      if (Array.isArray(m.material)) m.material = m.material.map((mm) => mm.clone())
      else if (m.material) m.material = (m.material as THREE.Material).clone()
      meshes.push(m)
      if (m.morphTargetDictionary) morphMeshes.push(m)
    }
  })
  const rest: Record<string, THREE.Quaternion> = {}
  for (const n of ANIM_BONES) {
    const b = bones[n]
    if (b) rest[n] = b.quaternion.clone()
  }
  return { bones, rest, armDir: captureArmDirs(bones), root: clone, morphMeshes, meshes }
}

// Pose arms + legs toward the given angles and set the chest/waist/hip morphs.
// Scratch objects reused every frame (driveFigure runs per figure per frame).
const _pq = new THREE.Quaternion()
const _pqInv = new THREE.Quaternion()
const _rq = new THREE.Quaternion()
const _q = new THREE.Quaternion()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _tgt = new THREE.Vector3()
const _axis = new THREE.Vector3()
const _fwd = new THREE.Vector3()

// Rotate bone `b` by a rotation expressed in WORLD space. three's
// rotateOnWorldAxis only works when the parent is unrotated; skeleton bones sit
// under rotated parents (clavicle, spine, pelvis…), so convert the world
// rotation into the parent's frame: qLocal = parentW⁻¹ · qWorld · parentW.
function rotateBoneWorld(b: Object3D, qWorld: THREE.Quaternion) {
  if (b.parent) {
    b.parent.getWorldQuaternion(_pq)
    _pqInv.copy(_pq).invert()
    _q.copy(_pqInv).multiply(qWorld).multiply(_pq)
  } else {
    _q.copy(qWorld)
  }
  b.quaternion.premultiply(_q)
}

function driveFigure(fig: Figure, c: PoseAngles, morphs: Morphs, breathe: number) {
  // Body frame in world space (follows the idle sway / any root transform).
  fig.root.getWorldQuaternion(_rq)
  const bodyX = WORLD_X.clone().applyQuaternion(_rq) // body's lateral axis
  _fwd.set(0, 0, 1).applyQuaternion(_rq) // body's facing (+Z = towards camera)

  // Reset every animated bone to bind first, so world matrices below are
  // measured from the rest pose rather than last frame's pose.
  for (const n of ANIM_BONES) {
    const b = fig.bones[n]
    const r = fig.rest[n]
    if (b && r) b.quaternion.copy(r)
  }
  fig.root.updateWorldMatrix(true, true)

  // Hinge joints (knees, ankles, thighs): rotate about the body's lateral axis.
  const hinge = (name: string, angle: number) => {
    const b = fig.bones[name]
    if (!b || !angle) return
    rotateBoneWorld(b, _q.clone().setFromAxisAngle(bodyX, angle))
    b.updateWorldMatrix(false, true)
  }

  // Upperarm: AIM the current shoulder→elbow direction at the target elevation
  // (in the body's frame). Symmetric on the mirrored L/R shoulders.
  const aimArm = (side: 'L' | 'R', el: number) => {
    const up = fig.bones[`upperarm_${side}`]
    const lo = fig.bones[`lowerarm_${side}`]
    if (!up || !lo) return
    up.getWorldPosition(_a)
    lo.getWorldPosition(_b)
    _dir.subVectors(_b, _a)
    if (_dir.lengthSq() < 1e-12) return
    _dir.normalize()
    _tgt.copy(armTargetDir(side, el)).applyQuaternion(_rq)
    rotateBoneWorld(up, _q.clone().setFromUnitVectors(_dir, _tgt))
    up.updateWorldMatrix(false, true)
  }

  // Elbow: flex so the hand comes FORWARD, about the axis perpendicular to the
  // (posed) upper arm and the body's facing — correct whether the arm hangs down
  // or is raised out to the side.
  const elbow = (side: 'L' | 'R', angle: number) => {
    const up = fig.bones[`upperarm_${side}`]
    const lo = fig.bones[`lowerarm_${side}`]
    if (!up || !lo || !angle) return
    up.getWorldPosition(_a)
    lo.getWorldPosition(_b)
    _dir.subVectors(_b, _a).normalize()
    _axis.crossVectors(_dir, _fwd)
    if (_axis.lengthSq() < 1e-8) return
    _axis.normalize()
    rotateBoneWorld(lo, _q.clone().setFromAxisAngle(_axis, angle))
    lo.updateWorldMatrix(false, true)
  }

  // Relaxed hand: curl each finger segment toward the palm. The palm direction is
  // derived from the hand's own geometry (finger direction × knuckle line), so it
  // is correct for both mirrored hands in any arm pose.
  const _p = new THREE.Vector3()
  const _k = new THREE.Vector3()
  const _c = new THREE.Vector3()
  const handPose = (side: 'L' | 'R') => {
    const B = fig.bones
    const i0 = B[`index00_${side}`], p0 = B[`pinky00_${side}`], m0 = B[`middle00_${side}`], m1 = B[`middle01_${side}`]
    if (!i0 || !p0 || !m0 || !m1) return
    i0.getWorldPosition(_a); p0.getWorldPosition(_b)
    _k.subVectors(_a, _b) // knuckle line, pinky → index
    m0.getWorldPosition(_a); m1.getWorldPosition(_b)
    _dir.subVectors(_b, _a) // along the hand
    _p.crossVectors(_dir, _k).normalize() // palm normal (left hand)
    if (side === 'R') _p.negate() // mirrored hand
    for (const finger of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      const flex = FINGER_FLEX[finger]
      for (let s = 0; s < 3; s++) {
        const bone = B[`${finger}0${s + 1}_${side}`]
        if (!bone || !flex[s]) continue
        const next = B[`${finger}0${s + 2}_${side}`]
        bone.getWorldPosition(_a)
        if (next) { next.getWorldPosition(_c); _dir.subVectors(_c, _a) }
        else if (bone.parent) { bone.parent.getWorldPosition(_c); _dir.subVectors(_a, _c) } // tip: use segment direction
        _axis.crossVectors(_dir, _p)
        if (_axis.lengthSq() < 1e-12) continue
        _axis.normalize()
        rotateBoneWorld(bone, _q.clone().setFromAxisAngle(_axis, THREE.MathUtils.degToRad(flex[s])))
        bone.updateWorldMatrix(false, true)
      }
    }
  }

  aimArm('L', c.elL)
  aimArm('R', c.elR)
  elbow('L', c.laL)
  elbow('R', c.laR)
  handPose('L')
  handPose('R')
  hinge('thigh_L', c.thL)
  hinge('thigh_R', c.thR)
  hinge('calf_L', c.caL)
  hinge('calf_R', c.caR)
  hinge('foot_L', c.ftL)
  hinge('foot_R', c.ftR)
  for (const mesh of fig.morphMeshes) {
    const d = mesh.morphTargetDictionary!
    const infl = mesh.morphTargetInfluences
    if (!infl) continue
    if (d['morph_chest'] != null) infl[d['morph_chest']] = morphs.chest + breathe
    if (d['morph_waist'] != null) infl[d['morph_waist']] = morphs.waist
    if (d['morph_hips'] != null) infl[d['morph_hips']] = morphs.hips
  }
}

// --- Body-region skin hiding (A) --------------------------------------------
// So bare skin doesn't poke through clothing, we hide the body regions a worn
// garment covers (the standard game technique). The body is one skinned mesh, so
// we tag each vertex with its region (by dominant bone) and discard the covered
// ones in the shader.
const BODY_REGION = { other: 0, head: 1, torso: 2, arms: 3, hands: 4, legs: 5, feet: 6, neck: 7 } as const
function bodyRegionOf(bone: string): number {
  if (bone === 'head') return BODY_REGION.head
  if (bone === 'neck') return BODY_REGION.neck
  if (bone.startsWith('hand_') || /^(thumb|index|middle|ring|pinky)/.test(bone)) return BODY_REGION.hands
  if (bone.startsWith('upperarm_') || bone.startsWith('lowerarm_')) return BODY_REGION.arms
  if (bone.startsWith('foot_') || bone.startsWith('toes_')) return BODY_REGION.feet
  if (bone === 'pelvis' || bone.startsWith('thigh_') || bone.startsWith('calf_')) return BODY_REGION.legs
  if (bone.startsWith('spine') || bone.startsWith('breast') || bone.startsWith('clavicle_')) return BODY_REGION.torso
  return BODY_REGION.other
}
// Which body regions each worn garment hides.
const SLOT_HIDES: Partial<Record<Slot, number[]>> = {
  jacket: [BODY_REGION.torso],
  pants: [BODY_REGION.legs],
  gloves: [BODY_REGION.hands],
  boots: [BODY_REGION.feet],
}
function computeBodyRegions(mesh: SkinnedMesh): Uint8Array {
  const geo = mesh.geometry
  const si = geo.attributes.skinIndex as THREE.BufferAttribute
  const sw = geo.attributes.skinWeight as THREE.BufferAttribute
  const bones = mesh.skeleton.bones
  const n = geo.attributes.position.count
  const out = new Uint8Array(n)
  for (let v = 0; v < n; v++) {
    let bw = -1
    let bj = 0
    const w = [sw.getX(v), sw.getY(v), sw.getZ(v), sw.getW(v)]
    const j = [si.getX(v), si.getY(v), si.getZ(v), si.getW(v)]
    for (let k = 0; k < 4; k++) if (w[k] > bw) { bw = w[k]; bj = j[k] }
    out[v] = bodyRegionOf(bones[bj]?.name ?? '')
  }
  return out
}
// Shader patch for the body material:
//  • aHide → discard the fragment (skin under a garment).
//  • aBase → recolour the fragment as a dark base-layer / undersuit, so exposed
//    skin (e.g. arms under a sleeveless jacket) reads as clothing, not bare skin.
// A clean mid-charcoal base-layer (a "thermal" under the gear), NOT near-black —
// near-black read as a shadow/glitch. This is a deliberate fabric tone so the
// exposed arms under the sleeveless vest look clothed and intentional.
const BASE_LAYER_DEFAULT = new THREE.Color().setRGB(0.14, 0.145, 0.16) // linear
// The base-layer colour is a uniform so it can follow the garment: under a
// generated jacket/trousers (which can have small gaps) it takes that garment's
// own darkened colour, so a gap reads as lining instead of a light grey patch.
const baseLayerUniform = { value: BASE_LAYER_DEFAULT.clone() }
// Lining for the LEGS (aBase = 2): the trousers' own colour. One shared lining
// colour made the jacket's olive show through gaps in the back of trousers.
const baseLayerLegsUniform = { value: BASE_LAYER_DEFAULT.clone() }
/** Mean linear colour of a generated model's vertex colours (sRGB-encoded). */
function meanLinearColor(scene: Object3D): THREE.Color | null {
  let mesh: THREE.Mesh | null = null
  scene.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh })
  const col = (mesh as THREE.Mesh | null)?.geometry.attributes.color as THREE.BufferAttribute | undefined
  if (!col) return null
  const step = Math.max(1, Math.floor(col.count / 4000))
  const c = new THREE.Color(), sum = new THREE.Color(0, 0, 0)
  let n = 0
  for (let i = 0; i < col.count; i += step) {
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i), THREE.SRGBColorSpace)
    sum.r += c.r; sum.g += c.g; sum.b += c.b; n++
  }
  return n ? sum.multiplyScalar(1 / n) : null
}
function patchHideMaterial(mat: THREE.Material) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBaseLayer = baseLayerUniform
    shader.uniforms.uBaseLayerLegs = baseLayerLegsUniform
    shader.vertexShader =
      'attribute float aHide;\nattribute float aBase;\nvarying float vHide;\nvarying float vBase;\n' +
      shader.vertexShader.replace('void main() {', 'void main() {\n  vHide = aHide;\n  vBase = aBase;')
    shader.fragmentShader =
      'uniform vec3 uBaseLayer;\nuniform vec3 uBaseLayerLegs;\nvarying float vHide;\nvarying float vBase;\n' +
      shader.fragmentShader
        .replace('void main() {', 'void main() {\n  if (vHide > 0.5) discard;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( mix( diffuse, mix( uBaseLayer, uBaseLayerLegs, clamp( vBase - 1.0, 0.0, 1.0 ) ), min( vBase, 1.0 ) ), opacity );')
        // The skin's sheen (tinted with the skin tone) and clear coat must not
        // show on the base layer, or it glows skin-coloured at grazing angles.
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
#ifdef USE_SHEEN
  material.sheenColor *= ( 1.0 - min( vBase, 1.0 ) );
#endif
#ifdef USE_CLEARCOAT
  material.clearcoat *= ( 1.0 - min( vBase, 1.0 ) );
#endif`,
        )
  }
  mat.customProgramCacheKey = () => 'body-hide-base'
}

// Dress a template figure as a specific product: every template material is
// swapped for a product material by its part role (shell / panel / accent /
// armour / stitching / hardware), finish and colourway. The template's own
// material is kept on userData so re-dressing (colour change) starts clean.
function dressFigure(fig: Figure, finish: Finish, scheme: ColorScheme, plain = false, zones: FoldZone[] = []) {
  for (const m of fig.meshes) {
    const src = (m.userData.srcMat ??= m.material) as THREE.Material | THREE.Material[]
    const prev = m.material
    // `plain` garments (rain shells, base layers, armour vests) have no external
    // armour or contrast panels: those template parts are painted as shell.
    const role = (s: THREE.Material) => {
      const r = roleOf(s.name)
      return plain && (r === 'armor' || r === 'panel' || r === 'accent') ? 'shell' : r
    }
    const build = (s: THREE.Material) => gearMaterial(s, role(s), finish, scheme, zones)
    m.material = Array.isArray(src) ? src.map(build) : build(src)
    // free the previous product material (never the template's own)
    if (prev !== src) (Array.isArray(prev) ? prev : [prev]).forEach((pm) => pm.dispose())
  }
}

function RiggedHuman({
  skinTone,
  heightFactor,
  morphs,
  pose,
  idle,
  worn,
  bonesRef,
  onReady,
}: {
  skinTone: string
  heightFactor: number
  morphs: Morphs
  pose: PoseName
  idle: boolean
  worn: WornMap
  bonesRef: { current: Record<string, Object3D> }
  onReady: () => void
}) {
  const { scene } = useGLTF(AVATAR_URL)
  const gearScenes = useGLTF(GEAR_GLB_URLS)
  const gearBySlot = useMemo(() => {
    const m = {} as Record<Slot, Object3D>
    GEAR_GLB_ENTRIES.forEach(([slot], i) => {
      m[slot] = (gearScenes[i] as { scene: Object3D }).scene
    })
    return m
  }, [gearScenes])
  const skinRef = useRef<SkinnedMesh | null>(null)
  const dictRef = useRef<Record<string, number>>({})
  const restRef = useRef<Record<string, THREE.Quaternion>>({})
  const armDirRef = useRef<Record<string, THREE.Vector3>>({})
  const curRef = useRef<PoseAngles>({ ...STATIC_POSES[pose] })
  // Pose transition: eased from the angles held when the pose changed.
  const tweenRef = useRef<{ to: PoseName; from: PoseAngles; t: number }>({ to: pose, from: { ...STATIC_POSES[pose] }, t: 1 })
  const hideRef = useRef<{ hide: THREE.BufferAttribute; base: THREE.BufferAttribute; region: Uint8Array } | null>(null)

  // Build the body. Everything is RETURNED (not written to refs here): React
  // StrictMode runs memo functions twice in dev and keeps only one result, so
  // ref writes inside would point the posing code at the discarded clone (its
  // bones move, the visible body stays in the bind T-pose). Refs are synced from
  // the kept result just below.
  const built = useMemo(() => {
    const clone = skeletonClone(scene) as Object3D
    const bones: Record<string, Object3D> = {}
    clone.traverse((o: Object3D) => {
      if ((o as unknown as { isBone?: boolean }).isBone) bones[o.name] = o
    })
    let skinMesh: SkinnedMesh | null = null
    let dict: Record<string, number> = {}
    let hideData: { hide: THREE.BufferAttribute; base: THREE.BufferAttribute; region: Uint8Array } | null = null
    const skin = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(skinTone),
      roughness: 0.62,
      metalness: 0,
      clearcoat: 0.12,
      clearcoatRoughness: 0.6,
      sheen: 0.4,
      sheenColor: new THREE.Color(skinTone).multiplyScalar(1.25),
    })
    patchHideMaterial(skin)
    clone.traverse((o: Object3D) => {
      const m = o as SkinnedMesh
      if ((m as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh || (m as unknown as { isMesh?: boolean }).isMesh) {
        m.material = skin
        m.castShadow = true
        m.receiveShadow = true
        m.frustumCulled = false
        if (m.morphTargetDictionary) {
          skinMesh = m
          dict = m.morphTargetDictionary
        }
      }
    })
    // Tag each body vertex with its region + an aHide attribute (driven by worn).
    const bodyMesh = skinMesh as SkinnedMesh | null
    if (bodyMesh) {
      // Own the geometry: skeletonClone SHARES it with the source scene, so two
      // builds (React StrictMode runs this memo twice in dev) would both attach
      // their hide attributes to one geometry — the kept build then updates arrays
      // the mesh no longer uses, and skin hiding silently does nothing.
      bodyMesh.geometry = bodyMesh.geometry.clone()
      const region = computeBodyRegions(bodyMesh)
      const hide = new THREE.BufferAttribute(new Float32Array(region.length), 1)
      const base = new THREE.BufferAttribute(new Float32Array(region.length), 1)
      bodyMesh.geometry.setAttribute('aHide', hide)
      bodyMesh.geometry.setAttribute('aBase', base)
      hideData = { hide, base, region }
    }
    // Capture the rest (bind) rotations of the animated bones — the pose is then
    // applied every frame relative to these, so it stays non-destructive.
    const rest: Record<string, THREE.Quaternion> = {}
    for (const n of ANIM_BONES) {
      const b = bones[n]
      if (b) rest[n] = b.quaternion.clone()
    }
    // Ground + scale to height
    const box = new THREE.Box3().setFromObject(clone)
    const size = new THREE.Vector3()
    box.getSize(size)
    const s = (TARGET_HEIGHT / (size.y || 1)) * heightFactor
    clone.scale.setScalar(s)
    const b2 = new THREE.Box3().setFromObject(clone)
    clone.position.set(-(b2.min.x + b2.max.x) / 2, GROUND - b2.min.y, -(b2.min.z + b2.max.z) / 2)
    clone.updateMatrixWorld(true)
    return { clone, bones, rest, skinMesh: skinMesh as SkinnedMesh | null, dict, hideData, armDir: captureArmDirs(bones) }
  }, [scene, skinTone, heightFactor])
  const root = built.clone
  bonesRef.current = built.bones
  skinRef.current = built.skinMesh
  dictRef.current = built.dict
  restRef.current = built.rest
  armDirRef.current = built.armDir
  hideRef.current = built.hideData

  useEffect(() => {
    onReady()
  }, [root, onReady])

  // Dedicated per-product models that exist (see loadWearIndex) and are loaded.
  const [custom, setCustom] = useState<Record<string, Object3D>>({})
  const [customMeta, setCustomMeta] = useState<Record<string, WearMeta>>({})
  const OWN_SLOTS: Slot[] = [...GARMENT_SLOTS, 'helmet']
  const wornSlugs = OWN_SLOTS.map((s) => worn[s]?.slug ?? '').join('|')
  useEffect(() => {
    let alive = true
    loadWearIndex().then((index) => {
      if (alive) setCustomMeta(Object.fromEntries(index))
      for (const s of OWN_SLOTS) {
        const w = worn[s]
        if (!w?.slug || !w.wearGlb || !index.has(w.slug) || custom[w.slug]) continue
        const slug = w.slug
        loadCustom(w.wearGlb)
          .then((scene) => alive && setCustom((c) => ({ ...c, [slug]: scene })))
          .catch(() => {}) // listed but missing/broken → keep the parametric template
      }
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wornSlugs])

  // Vest-type armour is under the jacket (invisible in real life), so it is only
  // built when no jacket is worn.
  const jacketWorn = !!worn.jacket
  const pantsWorn = !!worn.pants
  // Geometry key per slot: which template/product model + the product's cut.
  // Colour changes don't re-clone (they only re-dress materials).
  const garmentKey = GARMENT_SLOTS.map((s) => {
    const w = worn[s]
    if (!w) return '-'
    if (s === 'back' && jacketWorn) return '-'
    // an unrigged product model (boots, trousers) is built separately below, not as a skinned template
    if ((s === 'boots' || s === 'pants' || s === 'jacket') && w.slug && custom[w.slug] && isRigidModel(custom[w.slug])) return '-'
    const own = w.slug && custom[w.slug] ? `own:${w.slug}` : ''
    return own || (templateSlot(s, w.spec) ? shapeKey(w.spec) || s : '-')
  }).join('|')
  // Each worn garment: an independent clone sharing the body's transform, posed
  // and morphed in lockstep via its own skeleton. Rendered as a <primitive>.
  const garments = useMemo(() => {
    const list: { slot: Slot; clone: Object3D; fig: Figure; own: boolean }[] = []
    for (const slot of GARMENT_SLOTS) {
      const w = worn[slot]
      if (!w) continue
      if (slot === 'back' && jacketWorn) continue
      const ownScene = w.slug ? custom[w.slug] : undefined
      if ((slot === 'boots' || slot === 'pants' || slot === 'jacket' || slot === 'back') && ownScene && isRigidModel(ownScene)) continue // see bootsModel / pantsModel / jacketModel / protModel
      const tSlot = templateSlot(slot, w.spec)
      const source = ownScene ?? (tSlot ? gearBySlot[tSlot] : undefined)
      if (!source) continue
      const clone = skeletonClone(source) as Object3D
      clone.scale.copy(root.scale)
      clone.position.copy(root.position)
      clone.quaternion.copy(root.quaternion)
      const ease = w.spec && 'ease' in w.spec ? w.spec.ease : slot === 'back' ? -0.006 : 0
      const fig = prepFigure(clone, Math.max(0.002, (SLOT_INFLATE[slot] ?? 0) + ease))
      // The product's cut (hem / cuff / shaft). Dedicated models are already cut.
      if (!ownScene && w.spec) {
        const cut: WearSpec = slot === 'back' ? { slot: 'jacket', style: 'base', finish: 'mesh', hem: -0.02, ease: 0 } : w.spec
        for (const m of fig.meshes) if ((m as SkinnedMesh).isSkinnedMesh) shapeGarment(m as SkinnedMesh, cut)
        // Fit: the jacket template is authored loose/puffy; pull it in to how
        // this type of jacket really sits (leather close, rain shell loose).
        if (built.skinMesh && cut.slot === 'jacket') {
          const fit = slot === 'back' ? JACKET_FIT.vest : JACKET_FIT[cut.style]
          fitToBody(fig.meshes, built.skinMesh, fit)
        }
        // Tall boots: the stretched shaft must wrap the calf + trouser leg.
        if (built.skinMesh && cut.slot === 'boots' && cut.shaft >= 1) ensureClearance(fig.meshes, built.skinMesh, 0.021, 0.11)
      }
      list.push({ slot, clone, fig, own: !!ownScene })
    }
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [garmentKey, gearBySlot, root])

  // Dress each template garment as its product (per-part colours + finish). A
  // dedicated product model keeps its own authored materials.
  const dressKey = GARMENT_SLOTS.map((s) => {
    const w = worn[s]
    return w ? `${w.color}${w.accent}${w.twoTone ? 2 : 1}` : '-'
  }).join('|')
  useEffect(() => {
    for (const { slot, fig, own } of garments) {
      const w = worn[slot]
      if (!w || own) continue
      const finish: Finish = slot === 'back' && w.spec ? vestFinish(w.spec) : w.spec && 'finish' in w.spec ? w.spec.finish : 'textile'
      const plain = slot === 'back' || (w.spec?.slot === 'jacket' && (w.spec.style === 'rain' || w.spec.style === 'base'))
      // where this garment creases (from its own skeleton)
      const skinned = fig.meshes.find((m) => (m as SkinnedMesh).isSkinnedMesh) as SkinnedMesh | undefined
      dressFigure(fig, finish, schemeOf(w), plain, skinned ? foldZones(slot, skinned.skeleton) : [])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [garments, dressKey])

  // Boot construction (sole, heel, toe cap, shin plate, buckles) on the boot's
  // own bones; rebuilt when the boot or its colourway changes.
  useEffect(() => {
    const g = garments.find((x) => x.slot === 'boots')
    const w = worn.boots
    if (!g || g.own || !w?.spec || w.spec.slot !== 'boots') return
    const skinned = g.fig.meshes.filter((m) => (m as SkinnedMesh).isSkinnedMesh) as SkinnedMesh[]
    return buildBootDetails(skinned, w.spec, schemeOf(w))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [garments, dressKey])

  // A dedicated rigid model of THESE boots (e.g. generated from the product
  // photo) replaces the template boot: one copy per foot bone.
  const bootsW = worn.boots
  const bootsScene = bootsW?.slug ? custom[bootsW.slug] : undefined
  const bootsModel = bootsScene && isRigidModel(bootsScene) ? bootsScene : undefined
  const bootsMeta = bootsW?.slug ? customMeta[bootsW.slug] : undefined

  // A generated model of THESE trousers replaces the template: it is fitted to
  // the avatar's legs and skinned to the body's own skeleton (see gear/soft.ts).
  const pantsW = worn.pants
  const pantsScene = pantsW?.slug ? custom[pantsW.slug] : undefined
  const pantsModel = pantsScene && isRigidModel(pantsScene) ? pantsScene : undefined
  const pantsMeta = pantsW?.slug ? customMeta[pantsW.slug] : undefined

  // Rigid gear: helmet + protection plates, attached to the body's live bones.
  const probe = useMemo(() => (built.skinMesh ? probeBody(built.skinMesh) : null), [built])
  const helmet = worn.helmet
  const helmetKey = helmet?.spec ? `${shapeKey(helmet.spec)}${helmet.color}${helmet.accent}${helmet.twoTone}` : ''
  // A dedicated model of THIS helmet (when one exists) replaces the procedural one.
  const helmetModel = helmet?.slug ? custom[helmet.slug] : undefined
  const helmetMeta = helmet?.slug ? customMeta[helmet.slug] : undefined
  useEffect(() => {
    if (!probe || !helmet?.spec || helmet.spec.slot !== 'helmet') return
    if (helmetModel) return buildHelmetFromModel(probe, helmetModel, helmetMeta, helmet.spec.finish)
    return buildHelmet(probe, helmet.spec, schemeOf(helmet))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probe, helmetKey, helmetModel, helmetMeta])
  const bootsFinish = bootsW?.spec && 'finish' in bootsW.spec ? bootsW.spec.finish : undefined
  const pantsFinish = pantsW?.spec && 'finish' in pantsW.spec ? pantsW.spec.finish : undefined
  useEffect(() => {
    if (!probe || !bootsModel) return
    return buildBootsFromModel(probe, bootsModel, bootsMeta, bootsFinish)
  }, [probe, bootsModel, bootsMeta, bootsFinish])
  useEffect(() => {
    if (!probe || !pantsModel) return
    return buildPantsFromModel(probe, pantsModel, pantsMeta, pantsFinish)
  }, [probe, pantsModel, pantsMeta, pantsFinish])
  // A generated jacket, already fitted and un-posed offline (jacket_fit.py).
  const jacketW = worn.jacket
  const jacketScene = jacketW?.slug ? custom[jacketW.slug] : undefined
  const jacketModel = jacketScene && isRigidModel(jacketScene) ? jacketScene : undefined
  const jacketMeta = jacketW?.slug ? customMeta[jacketW.slug] : undefined
  const jacketFinish = jacketW?.spec && 'finish' in jacketW.spec ? jacketW.spec.finish : undefined
  useEffect(() => {
    if (!probe || !jacketModel) return
    return buildJacketFromModel(probe, jacketModel, jacketMeta, jacketFinish)
  }, [probe, jacketModel, jacketMeta, jacketFinish])
  const prot = worn.back
  // A generated protector, fitted offline (protector_fit.py: rigid plates bound to
  // ONE spine bone; jacket_fit.py: sleeved body armour with inpainted weights).
  // Both ship their own binding, so the same rigged-garment path wears them.
  const protScene = prot?.slug ? custom[prot.slug] : undefined
  const protModel = protScene && isRigidModel(protScene) ? protScene : undefined
  const protMeta = prot?.slug ? customMeta[prot.slug] : undefined
  const protFinish = prot?.spec && 'finish' in prot.spec ? prot.spec.finish : undefined
  useEffect(() => {
    if (!probe || !protModel) return
    return buildJacketFromModel(probe, protModel, protMeta, protFinish)
  }, [probe, protModel, protMeta, protFinish])
  const protKey = prot?.spec ? `${shapeKey(prot.spec)}${prot.color}${prot.accent}${prot.twoTone}${jacketWorn}${pantsWorn}` : ''
  useEffect(() => {
    if (!probe || !prot?.spec || prot.spec.slot !== 'back' || protModel) return
    return buildProtection(probe, prot.spec, schemeOf(prot), { jacketWorn, pantsWorn })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probe, protKey, protModel])

  // A — hide skin fully covered by a garment; render any OTHER skin still showing
  // once gear is on (bare arms under the vest, neckline/waist gaps) as a clean
  // charcoal base-layer, so nothing reads as bare/glitchy skin. The face, gloved
  // hands and booted feet always keep their real material.
  const vestWorn = !jacketWorn && !!worn.back?.spec && worn.back.spec.slot === 'back' && (worn.back.spec.style === 'body' || worn.back.spec.style === 'shirt')
  useEffect(() => {
    const h = hideRef.current
    if (!h) return
    const covered = new Set<number>()
    let anyGear = false
    for (const slot of Object.keys(worn) as Slot[]) if (worn[slot]) anyGear = true
    for (const slot of Object.keys(SLOT_HIDES) as Slot[]) {
      if (worn[slot]) for (const r of SLOT_HIDES[slot]!) covered.add(r)
    }
    if (vestWorn) covered.add(BODY_REGION.torso)
    // A closed helmet model encloses the head (the neck stays visible below it).
    // An open-face model has a real face opening, so the face must show in it.
    const openFace = helmet?.spec?.slot === 'helmet' && helmet.spec.style === 'open'
    if (helmetModel && !openFace) covered.add(BODY_REGION.head)
    // A generated jacket / trousers can have small holes (cloth the un-posing tore
    // under the arms, gaps the generator left). Keep the body under them as the
    // dark base layer instead of hiding it, so a hole reads as lining, not as a
    // see-through gap to the background. (The template garments are closed, so
    // they still hide what they cover.)
    if (jacketModel && !vestWorn) covered.delete(BODY_REGION.torso)
    if (protModel && vestWorn) covered.delete(BODY_REGION.torso) // generated body armour: same reasoning
    if (pantsModel) covered.delete(BODY_REGION.legs)
    // ...and give the lining under them the garment's own (darkened) colour.
    const lining = (jacketModel && meanLinearColor(jacketModel)) || (protModel && vestWorn && meanLinearColor(protModel)) || (pantsModel && meanLinearColor(pantsModel)) || null
    baseLayerUniform.value.copy(lining ? lining.clone().multiplyScalar(0.7) : BASE_LAYER_DEFAULT)
    const legLining = (pantsModel && meanLinearColor(pantsModel)) || lining
    baseLayerLegsUniform.value.copy(legLining ? legLining.clone().multiplyScalar(0.7) : BASE_LAYER_DEFAULT)
    // Everything except the face/neck, gloved hands and booted feet reads as base layer.
    const baseRegions = new Set<number>([BODY_REGION.arms, BODY_REGION.torso, BODY_REGION.legs, BODY_REGION.other])
    const hideArr = h.hide.array as Float32Array
    const baseArr = h.base.array as Float32Array
    for (let v = 0; v < hideArr.length; v++) {
      const rg = h.region[v]
      const hidden = covered.has(rg)
      hideArr[v] = hidden ? 1 : 0
      baseArr[v] = !hidden && anyGear && baseRegions.has(rg) ? (rg === BODY_REGION.legs ? 2 : 1) : 0
    }
    h.hide.needsUpdate = true
    h.base.needsUpdate = true
  }, [worn, root, helmetModel, jacketModel, pantsModel, protModel])

  // The body as a drivable Figure (same code path as the garments).
  const bodyFig = useMemo<Figure>(
    () => ({ bones: bonesRef.current, rest: restRef.current, armDir: armDirRef.current, root, morphMeshes: skinRef.current ? [skinRef.current] : [], meshes: [] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [root],
  )

  useFrame((state, delta) => {
    const target = poseAnglesAt(pose)
    const c = curRef.current
    const tw = tweenRef.current
    if (tw.to !== pose) {
      tweenRef.current = { to: pose, from: { ...c }, t: 0 }
    }
    const tn = tweenRef.current
    if (tn.t < 1) {
      tn.t = prefersReducedMotion() ? 1 : Math.min(1, tn.t + Math.min(delta, 0.1) / POSE_BLEND_S)
      const e = tn.t < 0.5 ? 4 * tn.t * tn.t * tn.t : 1 - Math.pow(-2 * tn.t + 2, 3) / 2 // ease in-out
      for (const key of POSE_KEYS) c[key] = tn.from[key] + (target[key] - tn.from[key]) * e
    } else {
      for (const key of POSE_KEYS) c[key] = target[key]
    }
    const breathe = idle ? 0.04 * (0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 1.1)) : 0
    // Drive the body and every garment from the same angles → they stay in sync.
    driveFigure(bodyFig, c, morphs, breathe)
    for (const g of garments) driveFigure(g.fig, c, morphs, breathe)
  })

  return (
    <>
      <primitive object={root} />
      {garments.map((g) => (
        <primitive key={g.slot} object={g.clone} />
      ))}
    </>
  )
}

function Scene({ skinTone, scale, worn, morphs, pose, idle, bonesRef }: { skinTone: string; scale: AvatarScale; worn: WornMap; morphs: Morphs; pose: PoseName; idle: boolean; bonesRef: { current: Record<string, Object3D> } }) {
  const group = useRef<Group>(null)
  const [, setReady] = useState(0)
  const onReady = useMemo(() => () => setReady((v) => v + 1), [])
  const reduce = useMemo(prefersReducedMotion, [])
  const effIdle = idle && !reduce
  // Gentle front-facing idle sway.
  useFrame((state) => {
    const grp = group.current
    if (!grp) return
    grp.rotation.y = effIdle ? Math.sin(state.clock.elapsedTime * 0.3) * 0.35 : grp.rotation.y * 0.9
  })
  return (
    <group ref={group} position={[0, -0.02, 0]}>
      <ModelBoundary fallback={<FallbackFigure skinTone={skinTone} />}>
        <Suspense fallback={<FallbackFigure skinTone={skinTone} />}>
          <RiggedHuman skinTone={skinTone} heightFactor={scale.y} morphs={morphs} pose={pose} idle={effIdle} worn={worn} bonesRef={bonesRef} onReady={onReady} />
        </Suspense>
      </ModelBoundary>
    </group>
  )
}

export type { StageApi, ViewName, ViewRequest } from '@/components/StageCamera'

export function AvatarModel({
  skinTone,
  scale,
  worn,
  morphs,
  pose = 'relaxed',
  idle = true,
  view = INITIAL_VIEW,
  autoRotate = false,
  onUserInteract,
  apiRef,
}: {
  skinTone: string
  scale: AvatarScale
  worn: WornMap
  morphs: Morphs
  pose?: PoseName
  idle?: boolean
  /** Camera view to show; bump `nonce` to request it (animated after the first). */
  view?: ViewRequest
  autoRotate?: boolean
  /** The user dragged / zoomed the camera (cancels flights and auto-rotation). */
  onUserInteract?: () => void
  /** Receives the stage API (frame capture). */
  apiRef?: RefObject<StageApi | null>
}) {
  const bg = '#0e0f13'
  const bonesRef = useRef<Record<string, Object3D>>({})
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null)
  // Tone mapping: Khronos PBR Neutral, designed for colour-accurate PRODUCT
  // rendering (base colours come out as photographed). ACES Filmic, used before,
  // shifted hues (olive went yellow-green, reds toward orange) and desaturated.
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 0.0, 3.85], fov: 36 }}
      gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.0 }}
    >
      <color attach="background" args={[bg]} />
      <fog attach="fog" args={[bg, 4.5, 10]} />

      <ambientLight intensity={0.25} />
      <directionalLight position={[2.5, 4, 3]} intensity={2.4} color="#fff6ea" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02}>
        <orthographicCamera attach="shadow-camera" args={[-1.4, 1.4, 1.6, -1.4, 0.1, 10]} />
      </directionalLight>
      <directionalLight position={[-3, 1.5, 1]} intensity={0.9} color="#8fb4ff" />
      <pointLight position={[0, 1.2, -2.5]} intensity={5} color="#ffd9a8" />
      <pointLight position={[0, 2.5, 2]} intensity={8} color="#ffffff" />

      <Suspense fallback={null}>
        <Environment files="/hdri/studio.hdr" environmentIntensity={0.85} />
      </Suspense>

      <Scene skinTone={skinTone} scale={scale} worn={worn} morphs={morphs} pose={pose} idle={idle} bonesRef={bonesRef} />

      <ContactShadows position={[0, -0.92, 0]} opacity={0.6} scale={5} blur={2.6} far={2.2} resolution={1024} color="#000000" />

      {/* Distance limits, target and auto-rotate are driven by StageCameraController
          (close-ups relax the minimum distance; Full body restores it). */}
      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minPolarAngle={Math.PI * 0.28}
        maxPolarAngle={Math.PI * 0.6}
      />
      <StageCameraController controlsRef={controlsRef} view={view} heightFactor={scale.y} bonesRef={bonesRef} autoRotate={autoRotate} insetPx={STAGE_INSETS} onUserInteract={onUserInteract} />
      {apiRef && <FrameCapture apiRef={apiRef} />}

      <EffectComposer multisampling={0}>
        {/* Contact shading where garments meet (collar, cuffs, waist, boot tops). */}
        <N8AO aoRadius={0.09} distanceFalloff={0.6} intensity={2.2} quality="medium" />
        <Bloom mipmapBlur luminanceThreshold={0.9} luminanceSmoothing={0.2} intensity={0.35} />
        <Vignette eskil={false} offset={0.22} darkness={0.75} />
        <SMAA />
      </EffectComposer>
    </Canvas>
  )
}
