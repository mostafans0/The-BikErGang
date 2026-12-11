// Garment CUT: reshape a rigged template (in its bind space, before skinning)
// to a product's cut — jacket hem length + flare, glove cuff length, boot shaft
// height. Vertices keep their skin weights and morph deltas, so the reshaped
// garment still poses and morphs with the body.
import * as THREE from 'three'
import type { WearSpec } from '@/features/fitting-room/wearable'

/** Bind-space (mesh-space) position of a bone, from the skeleton's inverse bind matrix. */
export function bindPosition(skel: THREE.Skeleton, name: string): THREE.Vector3 | null {
  const i = skel.bones.findIndex((b) => b.name === name)
  if (i < 0) return null
  return new THREE.Vector3().setFromMatrixPosition(skel.boneInverses[i].clone().invert())
}

/** Height of a tall boot's top edge above the ground (mid-calf), metres. */
export const TALL_BOOT_TOP = 0.34

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** Apply the product's cut to one skinned mesh of the garment (geometry is already a private clone). */
export function shapeGarment(mesh: THREE.SkinnedMesh, spec: WearSpec) {
  const geo = mesh.geometry
  const pos = geo.attributes.position as THREE.BufferAttribute
  if (!geo.boundingBox) geo.computeBoundingBox()
  const bb = geo.boundingBox!
  let changed = false

  if (spec.slot === 'jacket' && spec.hem !== 0) {
    // Hem band = the lowest ~10 cm of the torso. Lengthen (or shorten) it
    // progressively toward the edge; a longer cut also flares slightly so it
    // drapes over the hips/trousers instead of cutting into them.
    const minY = bb.min.y
    const band = 0.1
    const flare = Math.max(0, spec.hem) * 1.15
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      if (Math.abs(x) > 0.3) continue // torso only, not the sleeves
      const t = smooth(minY + band, minY, y) // 0 above the band → 1 at the hem edge
      if (t <= 0) continue
      const k = 1 + flare * t
      pos.setXYZ(i, x * k, y - spec.hem * t, z * k + 0.01 * (k - 1))
      changed = true
    }
  }

  if (spec.slot === 'pants' && spec.drape > 0 && geo.attributes.normal) {
    // Room in the leg: ease the cloth outward below the hips (full amount from
    // mid-thigh down), leaving the waist snug so the jacket still sits over it.
    // Armour panels are eased the same amount, so they stay on the cloth.
    const nor = geo.attributes.normal as THREE.BufferAttribute
    const hip = bb.max.y - 0.14
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i)
      // …and taper back in over the lower shin so the leg tucks into a boot
      const t = smooth(hip, hip - 0.16, y) * smooth(0.26, 0.42, y)
      if (t <= 0) continue
      // horizontal ease only (a vertical component would lengthen/crumple the hem)
      const nx = nor.getX(i), nz = nor.getZ(i)
      const len = Math.hypot(nx, nz) || 1
      pos.setXYZ(i, pos.getX(i) + (nx / len) * spec.drape * t, y, pos.getZ(i) + (nz / len) * spec.drape * t)
      changed = true
    }
  }

  if (spec.slot === 'gloves' && spec.cuff < 1) {
    // Pull every vertex beyond `cuff` metres up the forearm back to the cuff
    // line, per hand → a short summer cuff or mid touring cuff.
    const skel = mesh.skeleton
    for (const side of ['L', 'R'] as const) {
      const wrist = bindPosition(skel, `hand_${side}`)
      const elbow = bindPosition(skel, `lowerarm_${side}`)
      if (!wrist || !elbow) continue
      const toElbow = elbow.clone().sub(wrist).normalize()
      const v = new THREE.Vector3()
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i)
        if (Math.sign(v.x) !== (side === 'L' ? 1 : -1)) continue
        const s = v.clone().sub(wrist).dot(toElbow)
        if (s <= spec.cuff) continue
        v.addScaledVector(toElbow, spec.cuff - s)
        // gently close the cuff opening onto the wrist
        pos.setXYZ(i, v.x, v.y, v.z)
        changed = true
      }
    }
  }

  if (spec.slot === 'boots' && spec.shaft >= 1) {
    // Tall boots (sport / touring / adventure) reach mid-calf; the template
    // stops just above the ankle. Stretch the shaft above the ankle up to
    // TALL_BOOT_TOP (the fit step then keeps it clear of the calf).
    const pivot = 0.13
    const top = 0.25 // the template's shaft top — a constant, so every layer of the boot stretches identically
    if (bb.max.y > pivot + 0.02 && bb.max.y < TALL_BOOT_TOP - 0.02) {
      const k = (TALL_BOOT_TOP - pivot) / (top - pivot)
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i)
        if (y > pivot) { pos.setY(i, pivot + (y - pivot) * k); changed = true }
      }
    }
  }

  if (spec.slot === 'boots' && spec.shaft < bb.max.y) {
    // Lower the shaft: everything above the collar line folds down onto it
    // (reads as the padded collar of a riding boot / urban riding shoe).
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i)
      if (y > spec.shaft) {
        pos.setY(i, spec.shaft + (y - spec.shaft) * 0.04)
        changed = true
      }
    }
  }

  if (changed) {
    // Keep the authored (seam-smoothed) normals: the cuts only stretch/fold
    // surfaces that keep their facing, and recomputing would crease UV seams.
    pos.needsUpdate = true
    geo.computeBoundingBox()
    geo.computeBoundingSphere()
  }
}
