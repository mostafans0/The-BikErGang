// RIGID gear — helmets and protection plates. Built procedurally in the body's
// bind (mesh) space from measurements of the actual body mesh (head size, leg /
// arm radius at the joint, chest and back surface), then attached to the live
// bones so they follow every pose. A bone child with local matrix
// boneInverse × bindMatrix sits exactly where the skinned body puts that bone.
import { applyPhotoBlend, hasPhoto, SURFACE } from './surface'
import type { Finish } from '@/features/fitting-room/wearable'
import * as THREE from 'three'
import type { ColorScheme, WearSpec } from '@/features/fitting-room/wearable'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mixHex, solidGearMaterial } from './look'

// ------------------------------------------------------------- body probe ----
export type BodyProbe = {
  mesh: THREE.SkinnedMesh
  pos: THREE.BufferAttribute
  dom: Int16Array // dominant bone index per vertex
  boneIndex: (name: string) => number
  bindPos: (name: string) => THREE.Vector3
  /** Attach `obj` (built in bind space) to a live bone. Returns a detach fn. */
  attach: (bone: string, obj: THREE.Object3D) => () => void
}

export function probeBody(mesh: THREE.SkinnedMesh): BodyProbe {
  const geo = mesh.geometry
  const si = geo.attributes.skinIndex as THREE.BufferAttribute
  const sw = geo.attributes.skinWeight as THREE.BufferAttribute
  const n = geo.attributes.position.count
  const dom = new Int16Array(n)
  for (let v = 0; v < n; v++) {
    let bw = -1, bj = 0
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(v, k)
      if (w > bw) { bw = w; bj = si.getComponent(v, k) }
    }
    dom[v] = bj
  }
  const bones = mesh.skeleton.bones
  const boneIndex = (name: string) => bones.findIndex((b) => b.name === name)
  const bindPos = (name: string) => {
    const i = boneIndex(name)
    return i < 0 ? new THREE.Vector3() : new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert())
  }
  const attach = (bone: string, obj: THREE.Object3D) => {
    const i = boneIndex(bone)
    if (i < 0) return () => {}
    const holder = new THREE.Group()
    holder.matrixAutoUpdate = false
    holder.matrix.copy(mesh.skeleton.boneInverses[i]).multiply(mesh.bindMatrix)
    holder.add(obj)
    bones[i].add(holder)
    return () => {
      bones[i].remove(holder)
      holder.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          m.geometry.dispose()
          const mats = Array.isArray(m.material) ? m.material : [m.material]
          mats.forEach((mm) => mm.dispose())
        }
      })
    }
  }
  return { mesh, pos: geo.attributes.position as THREE.BufferAttribute, dom, boneIndex, bindPos, attach }
}

/** Bind-space vertices whose dominant bone matches. */
export function vertsOf(p: BodyProbe, test: (bone: string) => boolean): THREE.Vector3[] {
  const names = p.mesh.skeleton.bones.map((b) => b.name)
  const out: THREE.Vector3[] = []
  for (let v = 0; v < p.dom.length; v++) {
    if (test(names[p.dom[v]] ?? '')) out.push(new THREE.Vector3().fromBufferAttribute(p.pos, v))
  }
  return out
}

/** Largest distance of `pts` from the line (origin, dir). */
function radiusAbout(pts: THREE.Vector3[], origin: THREE.Vector3, dir: THREE.Vector3): number {
  let r = 0
  const t = new THREE.Vector3()
  for (const q of pts) {
    t.subVectors(q, origin)
    t.addScaledVector(dir, -t.dot(dir))
    r = Math.max(r, t.length())
  }
  return r
}

// ------------------------------------------------------------ geometry kit ---
/** A patch of an ellipsoid: unit-sphere triangles kept by `keep(dir)`, then
 *  mapped to centre C + R·d' (with optional per-direction warp). Normals are the
 *  analytic ellipsoid normals, so there are no seam creases. */
function ellipsoidPatch(
  C: THREE.Vector3,
  R: THREE.Vector3,
  keep: (d: THREE.Vector3) => boolean,
  warp?: (d: THREE.Vector3, out: THREE.Vector3) => void,
  ws = 220,
  hs = 150,
): THREE.BufferGeometry {
  const sph = new THREE.SphereGeometry(1, ws, hs)
  const src = sph.attributes.position as THREE.BufferAttribute
  const idx = sph.index!.array
  const kept: number[] = []
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  // Smooth cut edges: a kept triangle's vertex that lies OUTSIDE the region is
  // slid onto the region boundary (bisection toward the triangle centre), so
  // openings get clean curved edges instead of a triangle staircase.
  const snapSum = new Map<number, THREE.Vector3>()
  const snapN = new Map<number, number>()
  const tri = [0, 0, 0]
  for (let i = 0; i < idx.length; i += 3) {
    a.fromBufferAttribute(src, idx[i]); b.fromBufferAttribute(src, idx[i + 1]); c.fromBufferAttribute(src, idx[i + 2])
    const cen = a.clone().add(b).add(c).normalize()
    if (!keep(cen)) continue
    kept.push(idx[i], idx[i + 1], idx[i + 2])
    tri[0] = idx[i]; tri[1] = idx[i + 1]; tri[2] = idx[i + 2]
    for (const vi of tri) {
      const v = new THREE.Vector3().fromBufferAttribute(src, vi)
      if (keep(v)) continue
      let lo = v.clone(), hi = cen.clone() // lo: outside, hi: inside
      for (let k = 0; k < 14; k++) {
        const mid = lo.clone().add(hi).normalize()
        if (keep(mid)) hi = mid
        else lo = mid
      }
      snapSum.set(vi, (snapSum.get(vi) ?? new THREE.Vector3()).add(hi))
      snapN.set(vi, (snapN.get(vi) ?? 0) + 1)
    }
  }
  const pos = new Float32Array(src.count * 3)
  const nor = new Float32Array(src.count * 3)
  const d = new THREE.Vector3(), w = new THREE.Vector3(), nn = new THREE.Vector3()
  for (let i = 0; i < src.count; i++) {
    const sn = snapSum.get(i)
    if (sn) d.copy(sn).normalize()
    else d.fromBufferAttribute(src, i)
    w.set(0, 0, 0)
    warp?.(d, w)
    pos[i * 3] = C.x + R.x * d.x + w.x
    pos[i * 3 + 1] = C.y + R.y * d.y + w.y
    pos[i * 3 + 2] = C.z + R.z * d.z + w.z
    nn.set(d.x / R.x, d.y / R.y, d.z / R.z).normalize()
    nor[i * 3] = nn.x; nor[i * 3 + 1] = nn.y; nor[i * 3 + 2] = nn.z
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  g.setAttribute('uv', sph.attributes.uv)
  g.setIndex(kept)
  sph.dispose()
  return g
}

/** A curved plate: a cylinder segment of `radius` around axis (origin, axis),
 *  centred on direction `face`, `height` tall, spanning `arc` radians. */
function curvedPlate(origin: THREE.Vector3, axis: THREE.Vector3, face: THREE.Vector3, radius: number, height: number, arc: number, offsetAlong = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, height, Math.max(12, Math.round(arc * 18)), 3, true, -arc / 2, arc)
  const Y = axis.clone().normalize()
  const Z = face.clone().addScaledVector(Y, -face.dot(Y)).normalize()
  const X = new THREE.Vector3().crossVectors(Y, Z)
  const m = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(origin.clone().addScaledVector(Y, offsetAlong))
  g.applyMatrix4(m)
  return g
}

/** A domed cap (kneecap / shoulder cup) facing `face`. */
function dome(center: THREE.Vector3, face: THREE.Vector3, rx: number, ry: number, depth: number, up: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2) // +Y hemisphere
  g.scale(rx, depth, ry)
  const Y = face.clone().normalize()
  const Z = up.clone().addScaledVector(Y, -up.dot(Y)).normalize()
  const X = new THREE.Vector3().crossVectors(Y, Z)
  g.applyMatrix4(new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(center))
  return g
}

// ------------------------------------------------------------------ helmet ---
export function buildHelmet(p: BodyProbe, spec: Extract<WearSpec, { slot: 'helmet' }>, scheme: ColorScheme): () => void {
  // Head size from the real mesh (vertices driven by the head bone).
  const head = vertsOf(p, (b) => b === 'head')
  const box = new THREE.Box3().setFromPoints(head)
  const c = box.getCenter(new THREE.Vector3())
  const r = box.getSize(new THREE.Vector3()).multiplyScalar(0.5)
  // Shell = head + EPS liner + shell (~4–4.5 cm all round, as on a real
  // helmet), sitting slightly up/back. Height is kept closer to width/depth so
  // the shell reads as a helmet (rounded), not an egg.
  const C = new THREE.Vector3(c.x, c.y + 0.006, c.z - 0.008)
  const R = new THREE.Vector3(r.x + 0.052, r.y * 0.97 + 0.046, r.z + 0.05)

  const full = spec.style === 'fullface' || spec.style === 'modular' || spec.style === 'adventure'
  const bottom = (d: THREE.Vector3) => d.y < (full && d.z > 0.2 ? -0.86 : -0.74 + 0.1 * Math.max(0, -d.z))
  const eyePort = (d: THREE.Vector3, m = 0) => d.z > 0.4 - m && d.y > -0.2 - m && d.y < 0.36 + m && Math.abs(d.x) < 0.7 + m
  const faceOpen = (d: THREE.Vector3, m = 0) => d.z > 0.22 - m && d.y < 0.4 + m && d.y > -1 && Math.abs(d.x) < 0.78 + m
  const opening = (d: THREE.Vector3) => (full ? eyePort(d) : faceOpen(d))
  const shellKeep = (d: THREE.Vector3) => !bottom(d) && !opening(d)
  // Real helmet silhouette (not an ellipsoid): the lower shell tapers in around
  // the jaw, the chin bar pushes forward, the crown is slightly flatter, and
  // adventure helmets get a longer, beaked chin.
  const ramp = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)))
  const warp = (d: THREE.Vector3, out: THREE.Vector3) => {
    const low = ramp(-d.y, 0.15, 0.85) // 0 at mid-height → 1 at the neck line
    out.x -= R.x * d.x * 0.13 * low
    if (full && d.z > 0) out.z += 0.016 * ramp(d.z, 0.1, 0.8) * ramp(-d.y, 0.05, 0.5)
    if (d.z < 0) out.z -= R.z * d.z * 0.06 * low // tuck the lower back in
    out.y -= R.y * d.y * 0.05 * ramp(d.y, 0.6, 1) // flatter crown
    if (spec.style === 'adventure' && d.z > 0.1 && d.y < -0.15) out.z += 0.028 * Math.min(1, (d.z - 0.1) / 0.6) * Math.min(1, (-0.15 - d.y) / 0.4)
  }

  const group = new THREE.Group()
  const isCarbon = spec.finish === 'carbon'
  const shellColor = isCarbon ? '#1b1d21' : scheme.base
  const shellMat = solidGearMaterial(shellColor, spec.finish)
  const shell = new THREE.Mesh(ellipsoidPatch(C, R, shellKeep, warp), shellMat)
  shell.castShadow = true
  group.add(shell)

  // Inner comfort liner (seen through the openings): dark brushed fabric.
  const liner = new THREE.Mesh(
    ellipsoidPatch(C, R.clone().multiplyScalar(0.965), shellKeep, warp),
    solidGearMaterial('#121316', 'textile', { side: THREE.BackSide }),
  )
  group.add(liner)

  // Rubber edge trim around the neck opening + eye port.
  const trimMat = solidGearMaterial('#0d0e10', 'tpu')
  const trim = new THREE.Mesh(
    ellipsoidPatch(C, R.clone().multiplyScalar(1.004), (d) => {
      if (bottom(d)) return false
      const nearBottom = !bottom(new THREE.Vector3(d.x, d.y - 0.07, d.z))
      const nearOpening = opening(new THREE.Vector3(d.x * 0.97, d.y * 0.97, d.z - 0.04)) && !opening(d)
      return !nearBottom || nearOpening
    }, warp),
    trimMat,
  )
  group.add(trim)

  // Graphic: a centre stripe in the accent colour (two-tone products) or a
  // tonal pinstripe (single-colour products).
  const stripeColor = scheme.twoTone ? scheme.accent : mixHex(scheme.base, scheme.accent, 0.8)
  const stripe = new THREE.Mesh(
    // crown → back of the helmet only (never across the visor or chin bar)
    ellipsoidPatch(C, R.clone().multiplyScalar(1.003), (d) => Math.abs(d.x) < (scheme.twoTone ? 0.11 : 0.035) && d.y > -0.35 && !(d.z > 0.2 && d.y < 0.5) && !bottom(d), warp),
    solidGearMaterial(stripeColor, spec.finish === 'carbon' ? 'polycarbonate' : spec.finish),
  )
  group.add(stripe)

  // Visor.
  const smoke = new THREE.MeshPhysicalMaterial({
    color: '#0b0d10', metalness: 0, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02,
    transparent: true, opacity: spec.style === 'open' ? 0.3 : 0.92, envMapIntensity: 2, depthWrite: false, side: THREE.DoubleSide,
  })
  if (spec.style === 'open') smoke.color.set('#2a3036')
  const visorKeep = full ? (d: THREE.Vector3) => eyePort(d, 0.045) && !bottom(d)
    : spec.style === 'open' ? (d: THREE.Vector3) => faceOpen(d, 0.02) && d.y > -0.8
    : (d: THREE.Vector3) => faceOpen(d, 0.02) && d.y > -0.05 // urban: short smoked visor
  const visor = new THREE.Mesh(ellipsoidPatch(C, R.clone().multiply(new THREE.Vector3(1.025, 1.02, full ? 1.035 : 1.07)), visorKeep, warp), smoke)
  visor.renderOrder = 2
  group.add(visor)

  // Visor pivots.
  const pivotMat = solidGearMaterial('#202328', 'abs')
  for (const sx of [-1, 1]) {
    const piv = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 24), pivotMat)
    piv.rotation.z = Math.PI / 2
    piv.position.set(C.x + sx * (R.x + 0.006), C.y + R.y * 0.08, C.z + R.z * 0.28)
    group.add(piv)
  }

  if (full) {
    // Chin vent: a dark grille panel flush with the chin bar.
    const ventMat = solidGearMaterial('#15171b', 'abs')
    const chin = new THREE.Mesh(
      ellipsoidPatch(C, R.clone().multiplyScalar(1.005), (d) => d.z > 0.75 && d.y < -0.42 && d.y > -0.6 && Math.abs(d.x) < 0.16, warp),
      ventMat,
    )
    group.add(chin)
    // Rear spoiler lip.
    const spoiler = new THREE.Mesh(
      ellipsoidPatch(C, R.clone().multiplyScalar(1.012), (d) => d.z < -0.55 && d.y > -0.2 && d.y < 0.05 && Math.abs(d.x) < 0.42, warp),
      ventMat,
    )
    group.add(spoiler)
  }
  if (spec.style === 'modular') {
    // Flip-up chin bar seam + hinge pods.
    const seam = new THREE.Mesh(ellipsoidPatch(C, R.clone().multiplyScalar(1.006), (d) => Math.abs(d.y + 0.24) < 0.012 && d.z > -0.1 && !bottom(d), warp), trimMat)
    group.add(seam)
    for (const sx of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 28), pivotMat)
      pod.rotation.z = Math.PI / 2
      pod.position.set(C.x + sx * (R.x + 0.007), C.y - R.y * 0.22, C.z + R.z * 0.05)
      group.add(pod)
    }
  }
  if (spec.style === 'adventure') {
    // The peak: a longer-radius band above the visor so it projects forward.
    const peak = new THREE.Mesh(
      ellipsoidPatch(new THREE.Vector3(C.x, C.y - 0.005, C.z - 0.01), new THREE.Vector3(R.x * 1.03, R.y * 1.04, R.z * 1.5), (d) => d.y > 0.33 && d.y < 0.47 && d.z > 0.25 && Math.abs(d.x) < 0.62),
      solidGearMaterial(scheme.base, spec.finish === 'carbon' ? 'carbon' : spec.finish, { side: THREE.DoubleSide }),
    )
    peak.castShadow = true
    group.add(peak)
  }
  if (spec.style === 'urban') {
    // Short leather-look neck curtain.
    const curtain = new THREE.Mesh(
      ellipsoidPatch(C, R.clone().multiply(new THREE.Vector3(0.98, 1, 0.98)), (d) => d.y < -0.7 && d.y > -0.86 && d.z < 0.1),
      solidGearMaterial('#1a1b1e', 'leather', { side: THREE.DoubleSide }),
    )
    group.add(curtain)
  }
  group.traverse((o) => { (o as THREE.Mesh).frustumCulled = false })
  return p.attach('head', group)
}

// -------------------------------------------------------------- protection ---
export function buildProtection(
  p: BodyProbe,
  spec: Extract<WearSpec, { slot: 'back' }>,
  scheme: ColorScheme,
  ctx: { jacketWorn: boolean; pantsWorn: boolean },
): () => void {
  const detach: (() => void)[] = []
  const shellFinish = spec.finish === 'mesh' ? 'tpu' : spec.finish
  const plateMat = () => solidGearMaterial(scheme.base, shellFinish, { side: THREE.DoubleSide })
  const accentMat = () => solidGearMaterial(scheme.twoTone ? scheme.accent : mixHex(scheme.base, scheme.accent, 0.6), 'tpu', { side: THREE.DoubleSide })
  const strapMat = () => solidGearMaterial('#141518', 'textile', { side: THREE.DoubleSide })
  const add = (bone: string, ...meshes: THREE.Mesh[]) => {
    const g = new THREE.Group()
    for (const m of meshes) { m.castShadow = true; m.frustumCulled = false; g.add(m) }
    detach.push(p.attach(bone, g))
  }

  // Under-garment armour is hidden by a worn jacket (as in real life — it is
  // inside the jacket); the UI explains this.
  const torsoVisible = !ctx.jacketWorn
  const wantsBack = spec.style === 'back' || spec.style === 'body' || spec.style === 'shirt'
  const wantsChest = spec.style === 'chest' || spec.style === 'body' || spec.style === 'shirt'
  const wantsElbow = spec.style === 'elbow' || spec.style === 'body' || spec.style === 'shirt'
  const wantsShoulder = spec.style === 'body' || spec.style === 'shirt'
  const soft = spec.style === 'shirt' // armoured shirt: thinner, softer pads
  const vest = spec.style === 'body' || spec.style === 'shirt'
  const over = vest ? 0.012 : 0.007 // clearance over the body (or over the shirt)

  // Torso cross-section helpers (bind space).
  const torso = vertsOf(p, (b) => /^spine|^breast|^clavicle/.test(b))
  const zc = torso.reduce((s, v) => s + v.z, 0) / Math.max(1, torso.length)
  const frontAt = (y: number, x: number) => torso.filter((v) => Math.abs(v.y - y) < 0.015 && Math.abs(v.x - x) < 0.03).reduce((m, v) => Math.max(m, v.z), -1)
  const backAt = (y: number) => torso.filter((v) => Math.abs(v.y - y) < 0.015 && Math.abs(v.x) < 0.04).reduce((m, v) => Math.min(m, v.z), 1)
  const UP = new THREE.Vector3(0, 1, 0)

  if (torsoVisible && wantsBack) {
    // Articulated spine protector: 6 overlapping segments from lumbar to the
    // shoulder blades, following the back's curve.
    const y0 = p.bindPos('spine01').y - 0.02
    const y1 = p.bindPos('spine03').y + 0.06
    const segs = 6
    const h = (y1 - y0) / segs
    for (let i = 0; i < segs; i++) {
      const y = y0 + h * (i + 0.5)
      const bz = backAt(y)
      if (bz > 0.9) continue
      const rad = zc - bz + over + (soft ? 0 : 0.004)
      const width = (soft ? 0.2 : 0.24) - Math.abs(i - 3) * 0.012
      const geo = curvedPlate(new THREE.Vector3(0, y, zc), UP, new THREE.Vector3(0, 0, -1), rad, h * 1.12, width / rad)
      const bone = y < p.bindPos('spine02').y ? 'spine01' : y < p.bindPos('spine03').y ? 'spine02' : 'spine03'
      add(bone, new THREE.Mesh(geo, i % 2 ? plateMat() : accentMat()))
    }
  }
  if (torsoVisible && wantsChest) {
    // Split chest plates (left/right pecs) around the torso's curve.
    const yc = p.bindPos('spine03').y - 0.03
    for (const sx of [-1, 1]) {
      const fz = frontAt(yc, sx * 0.09)
      if (fz < -0.9) continue
      const rad = fz - zc + over + 0.006
      const face = new THREE.Vector3(sx * Math.sin(0.33), 0, Math.cos(0.33))
      add('spine03', new THREE.Mesh(curvedPlate(new THREE.Vector3(0, yc, zc), UP, face, rad, soft ? 0.12 : 0.14, (soft ? 0.12 : 0.15) / rad), plateMat()))
    }
  }
  if (torsoVisible && wantsShoulder) {
    for (const s of ['L', 'R'] as const) {
      const sh = p.bindPos(`upperarm_${s}`)
      const out = new THREE.Vector3(s === 'L' ? 1 : -1, 0.55, 0).normalize()
      add(`upperarm_${s}`, new THREE.Mesh(dome(sh.clone().addScaledVector(out, 0.035), out, 0.065, 0.075, soft ? 0.02 : 0.03, new THREE.Vector3(0, 0, 1)), plateMat()))
    }
  }
  if (torsoVisible && wantsElbow) {
    for (const s of ['L', 'R'] as const) {
      const E = p.bindPos(`lowerarm_${s}`), W = p.bindPos(`hand_${s}`)
      const axis = W.clone().sub(E).normalize()
      const arm = vertsOf(p, (b) => b === `lowerarm_${s}` || b === `upperarm_${s}` || b === `lowerarm_twist_${s}` || b === `upperarm_twist_${s}`)
        .filter((v) => Math.abs(v.clone().sub(E).dot(axis)) < 0.03)
      const rad = radiusAbout(arm, E, axis) + over + 0.004
      const back = new THREE.Vector3(0, 0, -1)
      add(`lowerarm_${s}`,
        new THREE.Mesh(curvedPlate(E, axis, back, rad, 0.065, 2.4, 0.045), plateMat()),
        new THREE.Mesh(curvedPlate(E, axis, back, rad + 0.004, 0.06, 2.2, -0.012), accentMat()),
      )
    }
  }
  if (spec.style === 'knee') {
    // Articulated knee guard over the trousers (adventure style), with straps.
    for (const s of ['L', 'R'] as const) {
      const K = p.bindPos(`calf_${s}`), F = p.bindPos(`foot_${s}`)
      const axis = K.clone().sub(F).normalize() // up the shin
      const legAll = vertsOf(p, (b) => b === `calf_${s}` || b === `thigh_${s}` || b === `calf_twist_${s}` || b === `thigh_twist_${s}`)
      const gap = ctx.pantsWorn ? 0.022 : 0.01
      // Leg radius at a distance `along` the shin axis from the knee joint.
      const legR = (along: number) => radiusAbout(legAll.filter((v) => Math.abs(v.clone().sub(K).dot(axis) - along) < 0.015), K.clone().addScaledVector(axis, along), axis)
      const rad = legR(0) + gap
      const front = new THREE.Vector3(0, 0, 1)
      add(`calf_${s}`,
        // upper (thigh) cap, knee cup, lower shin plate — overlapping like real articulated guards
        new THREE.Mesh(curvedPlate(K, axis, front, legR(0.05) + gap, 0.07, 2.2, 0.05), plateMat()),
        new THREE.Mesh(curvedPlate(K, axis, front, rad + 0.006, 0.07, 2.1, -0.02), plateMat()),
        new THREE.Mesh(curvedPlate(K, axis, front, legR(-0.12) + gap + 0.003, 0.12, 2.0, -0.12), accentMat()),
        new THREE.Mesh(dome(K.clone().addScaledVector(front, rad + 0.006).addScaledVector(axis, -0.01), front, 0.042, 0.05, 0.022, axis), accentMat()),
        // elastic straps above and below the knee
        new THREE.Mesh(curvedPlate(K, axis, front, legR(0.1) + gap - 0.006, 0.024, Math.PI * 2 - 0.01, 0.1), strapMat()),
        new THREE.Mesh(curvedPlate(K, axis, front, legR(-0.17) + gap - 0.006, 0.024, Math.PI * 2 - 0.01, -0.17), strapMat()),
      )
    }
  }
  return () => detach.forEach((d) => d())
}

// -------------------------------------------------------------------- boots ---
// The boot template is a smooth foot-shaped shell. Real boots have
// construction: a rubber sole with a welt, a heel block, and (on tall boots) a
// shin plate and buckles. These are built from the boot's own geometry — the
// sole follows the actual footprint outline — and attached to the boot's bones.

/** 2D convex hull (monotone chain), counter-clockwise. */
function hull2(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: [number, number][] = []
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q) }
  const upper: [number, number][] = []
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q) }
  return lower.slice(0, -1).concat(upper.slice(0, -1))
}

/** A slab whose outline (x,z) is `outline` grown by `grow`, spanning y0..y1. */
function slab(outline: [number, number][], grow: number, y0: number, y1: number): THREE.BufferGeometry | null {
  if (outline.length < 3) return null
  const cx = outline.reduce((s, q) => s + q[0], 0) / outline.length
  const cz = outline.reduce((s, q) => s + q[1], 0) / outline.length
  const shape = new THREE.Shape()
  outline.forEach(([x, z], i) => {
    const dx = x - cx, dz = z - cz
    const len = Math.hypot(dx, dz) || 1
    const gx = x + (dx / len) * grow, gz = z + (dz / len) * grow
    if (i === 0) shape.moveTo(gx, -gz)
    else shape.lineTo(gx, -gz)
  })
  shape.closePath()
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2, curveSegments: 4 })
  g.rotateX(-Math.PI / 2) // shape (x,-z) + extrusion → (x, y, z)
  g.translate(0, y0, 0)
  return g
}

export function buildBootDetails(meshes: THREE.SkinnedMesh[], spec: Extract<WearSpec, { slot: 'boots' }>, scheme: ColorScheme): () => void {
  const first = meshes[0]
  if (!first) return () => {}
  const p = probeBody(first)
  const detach: (() => void)[] = []
  // All boot vertices (bind space), split by side.
  const all: THREE.Vector3[] = []
  for (const m of meshes) {
    const pos = m.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) all.push(new THREE.Vector3().fromBufferAttribute(pos, i))
  }
  const rubber = () => solidGearMaterial('#0e0f11', 'tpu')
  const plate = () => solidGearMaterial(scheme.twoTone ? scheme.accent : mixHex(scheme.base, '#000000', 0.35), 'polycarbonate', { side: THREE.DoubleSide })
  const metal = () => solidGearMaterial('#9aa0a8', 'polycarbonate', { metalness: 1, roughness: 0.35, clearcoat: 0 })
  const tall = spec.shaft >= 1

  for (const s of ['L', 'R'] as const) {
    const side = all.filter((v) => (s === 'L' ? v.x > 0 : v.x < 0))
    if (side.length < 20) continue
    const yMin = side.reduce((m, v) => Math.min(m, v.y), Infinity)
    const zMin = side.reduce((m, v) => Math.min(m, v.z), Infinity)
    const zMax = side.reduce((m, v) => Math.max(m, v.z), -Infinity)
    const len = zMax - zMin
    const foot = new THREE.Group()
    // Sole: the footprint outline, grown into a welt, as a rubber slab.
    const print = hull2(side.filter((v) => v.y < yMin + 0.035).map((v) => [v.x, v.z] as [number, number]))
    const sole = slab(print, 0.005, yMin - 0.003, yMin + 0.02)
    if (sole) foot.add(new THREE.Mesh(sole, rubber()))
    // Heel block: the rear third, a little proud of the sole and taller.
    const heelPrint = hull2(side.filter((v) => v.y < yMin + 0.035 && v.z < zMin + len * 0.34).map((v) => [v.x, v.z] as [number, number]))
    const heel = slab(heelPrint, 0.007, yMin - 0.003, yMin + 0.036)
    if (heel) foot.add(new THREE.Mesh(heel, rubber()))
    // Toe cap: a protective cap over the front of the foot (not on the urban shoe).
    if (spec.style !== 'urban') {
      const toe = side.filter((v) => v.z > zMax - len * 0.24)
      const tb = new THREE.Box3().setFromPoints(toe)
      const tc = tb.getCenter(new THREE.Vector3()), ts = tb.getSize(new THREE.Vector3())
      const cap = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2)
      cap.scale(ts.x * 0.5 + 0.002, ts.y * 0.5, ts.z * 0.56)
      cap.translate(tc.x, tb.min.y + ts.y * 0.5, tc.z - ts.z * 0.06)
      // a matte reinforced toe box in a darker tone of the boot — not a shiny dome
      foot.add(new THREE.Mesh(cap, solidGearMaterial(mixHex(scheme.base, '#000000', 0.3), 'tpu')))
    }
    foot.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false } })
    detach.push(p.attach(`foot_${s}`, foot))

    // Shaft hardware on the shin (tall boots) / a single strap buckle (riding boot).
    if (spec.style === 'urban') continue
    const K = p.bindPos(`calf_${s}`), F = p.bindPos(`foot_${s}`)
    const axis = K.clone().sub(F).normalize()
    const at = (y: number) => F.clone().addScaledVector(axis, (y - F.y) / (axis.y || 1))
    // shaft radius at a height — only the shaft ring itself, never the foot ahead of it
    const rAt = (y: number) => {
      const c = at(y)
      return radiusAbout(side.filter((v) => Math.abs(v.y - y) < 0.02 && Math.hypot(v.x - c.x, v.z - c.z) < 0.075), c, axis)
    }
    const shin = new THREE.Group()
    const outward = new THREE.Vector3(s === 'L' ? 1 : -1, 0, 0)
    if (tall && (spec.style === 'sport' || spec.style === 'adventure')) {
      const y = yMin + 0.25
      shin.add(new THREE.Mesh(curvedPlate(at(y), axis, new THREE.Vector3(0, 0, 1), rAt(y) + 0.005, 0.15, 1.9), plate()))
    }
    const buckleYs = tall ? (spec.style === 'adventure' ? [0.11, 0.2, 0.29] : [0.12, 0.27]) : [0.11]
    for (const by of buckleYs) {
      const y = yMin + by
      if (y > yMin + (tall ? 0.34 : spec.shaft) - 0.01) continue
      const r = rAt(y)
      // strap band around the shaft + a metal buckle on the outer side
      shin.add(new THREE.Mesh(curvedPlate(at(y), axis, outward, r + 0.003, 0.018, Math.PI * 1.25), rubber()))
      // Ratchet buckle: a low rounded base on the strap, a raised lever hinged
      // at its rear, and the strap's ridged tail — not a plain block.
      const sx = s === 'L' ? 1 : -1
      const base = new THREE.Mesh(new RoundedBoxGeometry(0.005, 0.02, 0.034, 3, 0.002), metal())
      base.position.copy(at(y)).addScaledVector(outward, r + 0.0055)
      const lever = new THREE.Mesh(new RoundedBoxGeometry(0.004, 0.014, 0.024, 3, 0.0018), metal())
      lever.position.copy(at(y)).addScaledVector(outward, r + 0.0095).add(new THREE.Vector3(0, 0, -0.004))
      lever.rotation.y = sx * 0.16 // lever tip sits slightly open
      const tail = new THREE.Mesh(new RoundedBoxGeometry(0.003, 0.012, 0.022, 2, 0.001), rubber())
      tail.position.copy(at(y)).addScaledVector(outward, r + 0.004).add(new THREE.Vector3(0, 0, 0.028))
      shin.add(base, lever, tail)
    }
    shin.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false } })
    detach.push(p.attach(`calf_${s}`, shin))
  }
  return () => detach.forEach((d) => d())
}

// --------------------------------------------------- generated-model prep ----
// Models generated from product photos carry positions + per-vertex sRGB colour
// only. To light them correctly they need normals, and colours in linear space.
// Done ONCE per source geometry and cached (a model is worn many times, and its
// left/right boot copies share one geometry). Note: BufferGeometry.clone() shares
// `userData` by reference, so a "converted" flag there would leak back onto the
// source and make later copies skip the conversion — hence the WeakMap.
const litCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()
export function litGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const hit = litCache.get(src)
  if (hit) return hit
  const g = src.clone()
  if (!g.attributes.normal) g.computeVertexNormals()
  const cc = g.attributes.color as THREE.BufferAttribute | undefined
  if (cc) {
    const tmp = new THREE.Color()
    // getX() already de-normalises normalized integer attributes to 0..1
    const scale = cc.normalized || cc.array instanceof Float32Array ? 1 : 1 / 255
    // Keep a 4th channel when present: on photo-textured garments it carries the
    // per-vertex PHOTO WEIGHT (how much of the product photo shows there).
    const k = cc.itemSize === 4 ? 4 : 3
    const out = new Float32Array(cc.count * k)
    for (let i = 0; i < cc.count; i++) {
      tmp.setRGB(cc.getX(i) * scale, cc.getY(i) * scale, cc.getZ(i) * scale, THREE.SRGBColorSpace)
      out[i * k] = tmp.r; out[i * k + 1] = tmp.g; out[i * k + 2] = tmp.b
      if (k === 4) out[i * k + 3] = cc.getW(i) * scale
    }
    g.setAttribute('color', new THREE.BufferAttribute(out, k))
  }
  litCache.set(src, g)
  return g
}

// ------------------------------------------------- helmet from a real model ---
/** Per-model placement hints (public/models/wear/index.json). */
export type WearMeta = {
  /** Degrees to turn the model about the vertical axis so its visor faces +Z (forward). */
  yaw?: number
  /** Degrees of forward/back tilt correction (about the left-right axis). */
  pitch?: number
  /** Extra uniform scale on top of the automatic head fit (1 = none). */
  scale?: number
  /** Offset in metres after fitting: [right, up, forward]. */
  offset?: [number, number, number]
  /** Trousers: clearance (metres) the legs keep before the cloth is pulled in. */
  slack?: number
}

/** Wear a dedicated helmet MODEL (e.g. generated from the product photo): turn
 *  it to face forward, scale it to this avatar's head and attach it to the head
 *  bone. The model is treated as a solid shell — the head is hidden inside it. */
export function buildHelmetFromModel(p: BodyProbe, scene: THREE.Object3D, meta: WearMeta = {}, finish?: Finish): () => void {
  const head = vertsOf(p, (b) => b === 'head')
  const box = new THREE.Box3().setFromPoints(head)
  const c = box.getCenter(new THREE.Vector3())
  const r = box.getSize(new THREE.Vector3()).multiplyScalar(0.5)
  // Same target envelope as the procedural helmets.
  const C = new THREE.Vector3(c.x, c.y + 0.006, c.z - 0.008)
  const R = new THREE.Vector3(r.x + 0.052, r.y * 0.97 + 0.046, r.z + 0.05)

  const model = scene.clone(true)
  // Orient first (so the bounding box below is measured in the worn orientation).
  const pivot = new THREE.Group()
  pivot.add(model)
  pivot.rotation.set(THREE.MathUtils.degToRad(meta.pitch ?? 0), THREE.MathUtils.degToRad(meta.yaw ?? 0), 0, 'YXZ')
  pivot.updateMatrixWorld(true)
  const mb = new THREE.Box3().setFromObject(pivot)
  const ms = mb.getSize(new THREE.Vector3())
  const mc = mb.getCenter(new THREE.Vector3())
  // Uniform scale: the helmet must enclose the head in every axis, so take the
  // largest of the three ratios (a real helmet is never squashed to fit).
  // (×0.95: the envelope R includes clearance the procedural shells need; a
  // real model at the full envelope reads slightly oversized.)
  const k = Math.max((2 * R.x) / (ms.x || 1), (2 * R.y) / (ms.y || 1), (2 * R.z) / (ms.z || 1)) * 0.95 * (meta.scale ?? 1)
  const fitted = new THREE.Group()
  fitted.add(pivot)
  pivot.position.copy(mc).multiplyScalar(-1) // centre the model on the group origin
  fitted.scale.setScalar(k)
  const o = meta.offset ?? [0, 0, 0]
  fitted.position.set(C.x + o[0], C.y + o[1], C.z + o[2])

  fitted.traverse((obj) => {
    const m = obj as THREE.Mesh
    if (!m.isMesh) return
    m.castShadow = true
    m.frustumCulled = false
    m.geometry = litGeometry(m.geometry) // normals + linear colours, cached per model
    // Painted-shell response for generated models (which carry colour only).
    const src = m.material as THREE.MeshStandardMaterial
    const photo = hasPhoto(m.geometry, src.map) ? src.map : null
    const mat = new THREE.MeshPhysicalMaterial({
      map: photo ? null : src.map ?? null,
      vertexColors: !!m.geometry.attributes.color,
      color: src.map || m.geometry.attributes.color ? 0xffffff : src.color,
      // satin paint: enough coat to catch a highlight without greying dark shells
      roughness: 0.62,
      metalness: 0,
      clearcoat: 0.22,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.7,
    })
    const surf = finish ? SURFACE[finish] : undefined
    if (surf) Object.assign(mat, surf)
    if (photo) applyPhotoBlend(mat, photo) // the product photo where it saw the shell
    m.material = mat
  })
  return p.attach('head', fitted)
}

// -------------------------------------------------- boots from a real model ---
/** True when a model has no skinned mesh — i.e. it is a rigid object to attach
 *  to a bone, not a garment to pose with the skeleton. */
export function isRigidModel(scene: THREE.Object3D): boolean {
  let skinned = false
  scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned = true })
  return !skinned
}

/** Wear a dedicated boot MODEL of ONE boot (toe toward +Z, sole on y = 0, as
 *  boots.py exports it): scale it to this avatar's foot and attach a copy to
 *  each foot bone, mirrored for the right foot. The boot is rigid, so its shaft
 *  follows the foot, not the shin. */
export function buildBootsFromModel(p: BodyProbe, scene: THREE.Object3D, meta: WearMeta = {}, finish?: Finish): () => void {
  const detach: (() => void)[] = []
  const src = new THREE.Box3().setFromObject(scene)
  const ss = src.getSize(new THREE.Vector3())
  const sc = src.getCenter(new THREE.Vector3())
  for (const s of ['L', 'R'] as const) {
    const foot = vertsOf(p, (b) => b === `foot_${s}` || b === `toes_${s}`)
    if (foot.length < 10) continue
    const fb = new THREE.Box3().setFromPoints(foot)
    const fs = fb.getSize(new THREE.Vector3())
    const fc = fb.getCenter(new THREE.Vector3())
    // A boot is a little longer and wider than the foot inside it (toe box,
    // heel counter, sole welt). Fit on length, but never narrower than the foot.
    const k = Math.max((fs.z * 1.14) / (ss.z || 1), (fs.x * 1.12) / (ss.x || 1)) * (meta.scale ?? 1)
    const model = scene.clone(true)
    const holder = new THREE.Group()
    holder.add(model)
    model.position.set(-sc.x, -src.min.y, -sc.z) // centre in x/z, sole at y = 0
    const mirror = s === 'R' ? -1 : 1 // the model is treated as a LEFT boot
    holder.scale.set(k * mirror, k, k)
    const o = meta.offset ?? [0, 0, 0]
    holder.position.set(fc.x + o[0] * mirror, fb.min.y - 0.012 + o[1], fc.z + fs.z * 0.02 + o[2])
    holder.rotation.y = THREE.MathUtils.degToRad((meta.yaw ?? 0) * mirror)
    holder.traverse((obj) => {
      const m = obj as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.frustumCulled = false
      m.geometry = litGeometry(m.geometry) // normals + linear colours, cached per model
      const srcMat = m.material as THREE.MeshStandardMaterial
      const photo = hasPhoto(m.geometry, srcMat.map) ? srcMat.map : null
      const mat = new THREE.MeshPhysicalMaterial({
        map: photo ? null : srcMat.map ?? null,
        vertexColors: !!m.geometry.attributes.color,
        color: srcMat.map || m.geometry.attributes.color ? 0xffffff : srcMat.color,
        roughness: 0.72, // leather / microfibre upper
        metalness: 0,
        clearcoat: 0.12,
        clearcoatRoughness: 0.45,
        envMapIntensity: 0.7,
        side: THREE.DoubleSide, // the mirrored copy flips winding
      })
      const surf = finish ? SURFACE[finish] : undefined
      // A boot UPPER is never glossy: even a waterproof (laminate) boot keeps its
      // membrane inside. The shared laminate/leather coats made grey boots read as
      // chrome, so footwear keeps the matte range whatever its material.
      if (surf) Object.assign(mat, surf, { roughness: Math.max(surf.roughness, 0.7), clearcoat: Math.min(surf.clearcoat, 0.12) })
      // NOTE: the right boot is the left one MIRRORED, so its photo (and any logo
      // or text on it) reads mirrored. Documented limitation (no right-boot photo).
      if (photo) applyPhotoBlend(mat, photo)
      m.material = mat
    })
    detach.push(p.attach(`foot_${s}`, holder))
  }
  return () => detach.forEach((d) => d())
}
