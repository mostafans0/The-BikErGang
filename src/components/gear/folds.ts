// Where each garment creases. Real cloth bunches where the body bends or the
// fabric is gathered: inside the elbows, under the arms, at the waist, across
// the hips, behind/around the knees, and stacked above the boot. Each zone is
// placed from the garment's own skeleton (bind space), so it is right for any
// body the template is fitted to and stays glued to the cloth in every pose.
import * as THREE from 'three'
import type { Slot } from '@/features/fitting-room/types'
import type { FoldZone } from './look'
import { bindPosition } from './shape'

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

export function foldZones(slot: Slot, skel: THREE.Skeleton): FoldZone[] {
  const at = (n: string) => bindPosition(skel, n)
  const zones: FoldZone[] = []
  const add = (center: THREE.Vector3 | null, axis: THREE.Vector3, radius: number, gain: number) => {
    if (center) zones.push({ center, axis: axis.clone().normalize(), radius, gain })
  }
  if (slot === 'jacket' || slot === 'back') {
    for (const s of ['L', 'R'] as const) {
      const sx = s === 'L' ? 1 : -1
      const elbow = at(`lowerarm_${s}`), wrist = at(`hand_${s}`), shoulder = at(`upperarm_${s}`)
      if (elbow && wrist && shoulder) {
        const fore = wrist.clone().sub(elbow)
        // sleeve: compression folds across the arm at the elbow, lighter ones toward the cuff
        add(elbow, fore, 0.075, 1)
        add(elbow.clone().addScaledVector(fore, 0.75), fore, 0.05, 0.5)
        // armpit / shoulder: diagonal pull folds fanning from under the arm
        add(shoulder.clone().add(V(-sx * 0.03, -0.08, 0)), V(sx * 0.55, 0.85, 0), 0.06, 0.7)
      }
    }
    // waist: horizontal gathers where the jacket sits on the hips / belt
    const waist = at('spine01')
    if (waist) {
      add(waist.clone().add(V(0, 0, 0.1)), V(0.15, 1, 0), 0.085, 0.5)
      add(waist.clone().add(V(0, 0, -0.1)), V(-0.15, 1, 0), 0.085, 0.5)
    }
  }
  if (slot === 'pants') {
    for (const s of ['L', 'R'] as const) {
      const sx = s === 'L' ? 1 : -1
      const hip = at(`thigh_${s}`), knee = at(`calf_${s}`), ankle = at(`foot_${s}`)
      if (hip && knee && ankle) {
        const shin = ankle.clone().sub(knee)
        // knee: folds across the leg; ankle: the trouser stacking above the boot
        add(knee, shin, 0.085, 1)
        add(knee.clone().addScaledVector(shin, 0.6), shin, 0.07, 0.9)
        // hip crease: diagonal "whiskers" from the crotch toward the hip
        add(hip.clone().add(V(-sx * 0.02, -0.02, 0.05)), V(sx * 0.6, 0.8, 0), 0.075, 0.6)
      }
    }
  }
  if (slot === 'gloves') {
    for (const s of ['L', 'R'] as const) {
      const wrist = at(`hand_${s}`), elbow = at(`lowerarm_${s}`)
      if (wrist && elbow) add(wrist, elbow.clone().sub(wrist), 0.05, 0.7) // wrist flex crease
    }
  }
  if (slot === 'boots') {
    for (const s of ['L', 'R'] as const) {
      const ankle = at(`foot_${s}`)
      if (ankle) add(ankle.clone().add(V(0, 0.01, 0.03)), V(0, 1, 0.5), 0.06, 0.8) // ankle flex crease
    }
  }
  return zones
}
