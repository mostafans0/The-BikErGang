// SOFT garments from a generated model — trousers.
//
// A model generated from a product photo is an unrigged shell. To wear it, the
// fitting room (which has the avatar) does two things at load time:
//   1. FIT: scale and place the trousers on this avatar's legs — waist to
//      ankle, hip width, depth — in the body's bind space.
//   2. SKIN: give every trouser vertex the skin weights of the nearest point on
//      the body beneath it, and bind the result to the BODY's own skeleton. It
//      then follows every pose with no skeleton of its own.
// This is workable for trousers because the legs barely move in the fitting
// room's poses and each leg is a simple tube around one limb. (It is NOT how to
// do jackets: sleeves that touch the torso in the photo get torso weights.)
import * as THREE from 'three'
import { nearestBodyVertex } from './fit'
import { litGeometry, vertsOf, type BodyProbe, type WearMeta } from './rigid'
import type { Finish } from '@/features/fitting-room/wearable'
import { applyPhotoBlend, hasPhoto, SURFACE, type Surface } from './surface'

const LEG = (b: string) => b === 'pelvis' || /^(thigh|calf)(_twist)?_[LR]$/.test(b)

export function buildPantsFromModel(p: BodyProbe, scene: THREE.Object3D, meta: WearMeta = {}, finish?: Finish): () => void {
  let src: THREE.Mesh | null = null
  scene.traverse((o) => { if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh })
  const body = p.mesh
  if (!src || !body.parent) return () => {}
  const base = litGeometry((src as THREE.Mesh).geometry) // normals + linear colours (cached)

  // --- 1. fit ---------------------------------------------------------------
  // Target: the avatar's legs + pelvis, with a little ease.
  const legs = new THREE.Box3().setFromPoints(vertsOf(p, LEG))
  const ankleY = Math.min(p.bindPos('foot_L').y, p.bindPos('foot_R').y) + 0.03 // hem sits just above the ankle joint
  const waistY = legs.max.y + 0.015
  const ease = 0.016
  const target = new THREE.Box3(
    new THREE.Vector3(legs.min.x - ease, ankleY, legs.min.z - ease),
    new THREE.Vector3(legs.max.x + ease, waistY, legs.max.z + ease),
  )
  base.computeBoundingBox()
  const mb = base.boundingBox!
  const ms = mb.getSize(new THREE.Vector3())
  const ts = target.getSize(new THREE.Vector3())
  const k = meta.scale ?? 1
  const sx = (ts.x / (ms.x || 1)) * k
  const sy = ts.y / (ms.y || 1)
  // depth follows width (so the cut keeps its proportions) but must cover the legs
  const sz = Math.max(ts.z / (ms.z || 1), sx * 0.9) * k
  const mc = mb.getCenter(new THREE.Vector3())
  const tc = target.getCenter(new THREE.Vector3())
  const o = meta.offset ?? [0, 0, 0]
  const fit = new THREE.Matrix4()
    .makeTranslation(tc.x + o[0], target.min.y + o[1], tc.z + o[2])
    .multiply(new THREE.Matrix4().makeScale(sx, sy, sz))
    .multiply(new THREE.Matrix4().makeTranslation(-mc.x, -mb.min.y, -mc.z))

  const geo = base.clone()
  geo.applyMatrix4(fit)

  return drapeAndSkin(p, geo, {
    name: 'pants-model',
    slack: meta.slack ?? 0.028, // riding trousers are cut with room
    keep: 0.45,
    // snug at the waistband (top 12 cm), so it sits UNDER a jacket's hem
    snug: (_x, y) => THREE.MathUtils.smoothstep(y, waistY - 0.2, waistY - 0.08),
    fallbackBone: 'pelvis',
    roughness: 0.82,
    photo: hasPhoto(geo, ((src as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map) ? ((src as THREE.Mesh).material as THREE.MeshStandardMaterial).map : null,
    surface: finish ? SURFACE[finish] : undefined,
  })
}

/** Wear a generated JACKET that jacket_fit.py has already fitted and brought into
 *  the avatar's rest pose ("prefit"): no box fit here — just a light drape onto
 *  this avatar and the same skinning as the trousers. In the rest pose the arms
 *  are well clear of the torso, so "nearest body vertex" cleanly separates sleeve
 *  from body (which it could not do in the photo's arms-down pose). */
export function buildJacketFromModel(p: BodyProbe, scene: THREE.Object3D, meta: WearMeta = {}, finish?: Finish): () => void {
  let src: THREE.Mesh | null = null
  scene.traverse((o) => { if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh })
  if (!src || !p.mesh.parent) return () => {}
  const geo = litGeometry((src as THREE.Mesh).geometry).clone()
  const wristX = (Math.abs(p.bindPos('hand_L').x) + Math.abs(p.bindPos('hand_R').x)) / 2
  // A RIGGED jacket (jacket_fit.py now ships the weight-inpainted skin weights
  // in JOINTS_0/WEIGHTS_0) is bound as-is. Re-deriving weights here from the
  // nearest body vertex threw the offline solve away and tore the cloth under
  // the arms, and re-pulling it toward the body undid the offline drape — so
  // the only runtime adaptation left is pushing cloth OUT where this user's
  // body shape (chest/waist morphs) would poke through it.
  if (geo.attributes.skinIndex && geo.attributes.skinWeight) {
    const photo = ((src as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map ?? null
    return drapeAndSkin(p, geo, {
      name: 'jacket-model',
      slack: Infinity, // never pull in
      keep: 1,
      snug: () => 0,
      fallbackBone: 'spine02',
      roughness: 0.7,
      ownWeights: true,
      photo: hasPhoto(geo, photo) ? photo : null,
      surface: finish ? SURFACE[finish] : undefined,
    })
  }
  return drapeAndSkin(p, geo, {
    name: 'jacket-model',
    slack: meta.slack ?? 0.03,
    keep: 0.8, // already draped offline: only tidy up what differs on this avatar
    // Snug at the sleeve ends (the last ~10 cm before the wrist, in the rest pose
    // where the arms point outward), so a glove's gauntlet sits cleanly OVER the
    // cuff instead of half poking through it.
    snug: (x) => THREE.MathUtils.smoothstep(Math.abs(x), wristX - 0.13, wristX - 0.04),
    fallbackBone: 'spine02',
    roughness: 0.7,
  })
}

type DrapeOpts = {
  name: string
  slack: number // clearance (m) the cloth keeps as-is
  keep: number // fraction of any excess beyond that which survives
  snug: (x: number, y: number) => number // 0..1: how tightly to hold the cloth to the body at this point (bind space)
  fallbackBone: string // for cloth with no body nearby
  roughness: number
  ownWeights?: boolean // the model already carries its skin weights (rigged offline): keep them
  /** Product photo projected onto the garment (jacket_fit.py): sampled through
   *  the model's UVs and blended with the vertex colours by the per-vertex photo
   *  weight in colour alpha — the photo where it saw the surface, the
   *  generator's colours elsewhere. */
  photo?: THREE.Texture | null
  surface?: Surface
}

/** Shared finish for generated soft garments: drape the cloth onto the body
 *  surface, copy skin weights from the body beneath, bind to the BODY skeleton. */
function drapeAndSkin(p: BodyProbe, geo: THREE.BufferGeometry, o: DrapeOpts): () => void {
  const body = p.mesh
  const bodyGeo = body.geometry
  const bPos = bodyGeo.attributes.position as THREE.BufferAttribute
  const bNor = bodyGeo.attributes.normal as THREE.BufferAttribute | undefined
  const near = nearestBodyVertex(body)
  const pos = geo.attributes.position as THREE.BufferAttribute
  const n = pos.count

  // Drape: wherever the cloth stands further off the body than this cut allows,
  // pull it in (keeping a fraction of the excess, so panels and folds survive);
  // wherever it would cut into the body, push it out.
  if (bNor) {
    const minClear = 0.005
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      const [dv, bi] = near(x, y, z)
      if (bi < 0) continue
      const nx = bNor.getX(bi), ny = bNor.getY(bi), nz = bNor.getZ(bi)
      const dp = nx * (x - bPos.getX(bi)) + ny * (y - bPos.getY(bi)) + nz * (z - bPos.getZ(bi))
      const d = dp > 0 ? Math.min(dv, dp) : dp // signed clearance (negative = inside the body)
      const t = o.snug(x, y)
      const allow = o.slack * (1 - t) + 0.006 * t
      const keepHere = o.keep * (1 - t)
      let want = d
      if (d > allow) want = allow + (d - allow) * keepHere
      else if (d < minClear) want = minClear
      if (want !== d) pos.setXYZ(i, x + nx * (want - d), y + ny * (want - d), z + nz * (want - d))
    }
    pos.needsUpdate = true
  }
  geo.computeVertexNormals()

  if (!o.ownWeights) skinFromNearest(p, geo, near, o.fallbackBone)
  return bindToBody(p, geo, o)
}

/** Skin: each vertex takes the weights of the nearest body vertex. */
function skinFromNearest(p: BodyProbe, geo: THREE.BufferGeometry, near: ReturnType<typeof nearestBodyVertex>, fallbackBone: string) {
  const bodyGeo = p.mesh.geometry
  const bIdx = bodyGeo.attributes.skinIndex as THREE.BufferAttribute
  const bW = bodyGeo.attributes.skinWeight as THREE.BufferAttribute
  const pos = geo.attributes.position as THREE.BufferAttribute
  const n = pos.count
  const skinIndex = new Uint16Array(n * 4)
  const skinWeight = new Float32Array(n * 4)
  const fallback = Math.max(0, p.boneIndex(fallbackBone))
  for (let i = 0; i < n; i++) {
    const [, bi] = near(pos.getX(i), pos.getY(i), pos.getZ(i))
    if (bi < 0) {
      skinIndex[i * 4] = fallback
      skinWeight[i * 4] = 1
      continue
    }
    for (let c = 0; c < 4; c++) {
      skinIndex[i * 4 + c] = bIdx.getComponent(bi, c)
      skinWeight[i * 4 + c] = bW.getComponent(bi, c)
    }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4))
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4))
}

/** Wrap the garment as a SkinnedMesh driven by the BODY's skeleton. */
function bindToBody(p: BodyProbe, geo: THREE.BufferGeometry, o: DrapeOpts): () => void {
  const body = p.mesh

  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: !!geo.attributes.color,
    color: 0xffffff,
    roughness: o.roughness,
    metalness: 0,
    sheen: 0.25,
    sheenRoughness: 0.8,
    envMapIntensity: 0.6,
    side: THREE.DoubleSide, // openings (waist, hems, cuffs, collar) show the inside
  })
  if (o.surface) Object.assign(mat, o.surface)
  if (o.photo) applyPhotoBlend(mat, o.photo)
  const mesh = new THREE.SkinnedMesh(geo, mat)
  mesh.name = o.name
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  // Same local transform + bind as the body mesh, driven by the body's skeleton.
  mesh.position.copy(body.position)
  mesh.quaternion.copy(body.quaternion)
  mesh.scale.copy(body.scale)
  body.parent!.add(mesh)
  mesh.bind(body.skeleton, body.bindMatrix)

  return () => {
    mesh.parent?.remove(mesh)
    geo.dispose()
    mat.dispose()
  }
}
