// Garment FIT: pull a loose template in toward the body so it sits like the
// real garment (leather is close-fitting; a rain shell hangs loose), instead of
// ballooning. For every garment vertex we measure its clearance to the body's
// surface (nearest body vertex, in the shared bind space) and compress any
// clearance beyond `clear` by `keep`, moving the vertex inward along its own
// (smooth) normal. Detail closer than `clear` — collars, seams, armour relief —
// is untouched, and nothing can pass inside the body.
import * as THREE from 'three'
import type { JacketStyle } from '@/features/fitting-room/wearable'

export type FitParams = { clear: number; keep: number }

/** How close each jacket type sits (metres of clearance kept as-is; fraction of the rest kept). */
export const JACKET_FIT: Record<JacketStyle | 'vest', FitParams> = {
  leather: { clear: 0.013, keep: 0.28 }, // race/sport fit
  mesh: { clear: 0.015, keep: 0.38 },
  textile: { clear: 0.018, keep: 0.45 },
  touring: { clear: 0.021, keep: 0.52 },
  adventure: { clear: 0.022, keep: 0.55 },
  rain: { clear: 0.03, keep: 0.8 }, // loose over-shell
  base: { clear: 0.005, keep: 0.12 }, // next-to-skin
  vest: { clear: 0.006, keep: 0.14 },
}

// Uniform hash grid over the body's bind-space vertices (built once per body).
type Grid = { cell: number; map: Map<number, number[]>; pos: THREE.BufferAttribute; nor: THREE.BufferAttribute | undefined }
const grids = new WeakMap<THREE.BufferGeometry, Grid>()
const key = (x: number, y: number, z: number) => ((x + 512) << 20) | ((y + 512) << 10) | (z + 512)
function gridFor(geo: THREE.BufferGeometry): Grid {
  let g = grids.get(geo)
  if (g) return g
  const pos = geo.attributes.position as THREE.BufferAttribute
  const cell = 0.03
  const map = new Map<number, number[]>()
  for (let i = 0; i < pos.count; i++) {
    const k = key(Math.floor(pos.getX(i) / cell), Math.floor(pos.getY(i) / cell), Math.floor(pos.getZ(i) / cell))
    const list = map.get(k)
    if (list) list.push(i)
    else map.set(k, [i])
  }
  g = { cell, map, pos, nor: geo.attributes.normal as THREE.BufferAttribute | undefined }
  grids.set(geo, g)
  return g
}

/** Nearest body vertex to (x,y,z) (searching up to ~12 cm): [distance, index]. */
function nearest(g: Grid, x: number, y: number, z: number): [number, number] {
  const cx = Math.floor(x / g.cell), cy = Math.floor(y / g.cell), cz = Math.floor(z / g.cell)
  let best = Infinity
  let bi = -1
  for (let ring = 1; ring <= 4; ring++) {
    for (let dx = -ring; dx <= ring; dx++)
      for (let dy = -ring; dy <= ring; dy++)
        for (let dz = -ring; dz <= ring; dz++) {
          // only the new shell of cells on each ring
          if (ring > 1 && Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < ring) continue
          const list = g.map.get(key(cx + dx, cy + dy, cz + dz))
          if (!list) continue
          for (const i of list) {
            const ex = g.pos.getX(i) - x, ey = g.pos.getY(i) - y, ez = g.pos.getZ(i) - z
            const d2 = ex * ex + ey * ey + ez * ez
            if (d2 < best) { best = d2; bi = i }
          }
        }
    // a hit closer than the searched radius can't be beaten by a farther ring
    if (best < (ring * g.cell) ** 2) break
  }
  return [Math.sqrt(best), bi]
}

/** Fit a garment (all its layer meshes, private geometry) to the body.
 *
 *  The pull distance is decided by the garment's main SHELL (its largest mesh)
 *  and recorded per body vertex; every other layer (panels, piping, stitching,
 *  hardware) then moves by the shell's amount at the same spot. The whole stack
 *  therefore moves as one and keeps its authored millimetre spacing — computing
 *  each layer from its own clearance would squeeze the layers into each other. */
export function fitToBody(meshes: THREE.Mesh[], body: THREE.Mesh, p: FitParams) {
  if (!meshes.length) return
  const g = gridFor(body.geometry)
  const count = (m: THREE.Mesh) => (m.geometry.attributes.position as THREE.BufferAttribute).count
  const shell = meshes.reduce((a, b) => (count(b) > count(a) ? b : a))

  // Surface clearance of a point + its nearest body vertex.
  const probe = (x: number, y: number, z: number): [number, number, number] => {
    const [dv, bi] = nearest(g, x, y, z)
    if (bi < 0) return [0, -1, dv]
    // Distance to the tangent plane at that vertex (smooth), not to the vertex
    // itself (noisy at the body's ~1 cm vertex spacing).
    let d = dv
    if (g.nor) {
      const dp = g.nor.getX(bi) * (x - g.pos.getX(bi)) + g.nor.getY(bi) * (y - g.pos.getY(bi)) + g.nor.getZ(bi) * (z - g.pos.getZ(bi))
      if (dp > 0) d = Math.min(dv, dp)
    }
    return [d, bi, dv]
  }
  const move = (pos: THREE.BufferAttribute, i: number, bi: number, pull: number, dv: number) => {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    // Straight toward the body along the BODY's normal there — one direction
    // shared by every layer at that spot.
    if (g.nor) pos.setXYZ(i, x - g.nor.getX(bi) * pull, y - g.nor.getY(bi) * pull, z - g.nor.getZ(bi) * pull)
    else {
      const k = pull / (dv || 1)
      pos.setXYZ(i, x + (g.pos.getX(bi) - x) * k, y + (g.pos.getY(bi) - y) * k, z + (g.pos.getZ(bi) - z) * k)
    }
  }
  const pullFor = (d: number) => (d > p.clear ? (d - p.clear) * (1 - p.keep) : 0)

  // Pass 1 — the shell: move it, remembering each shell vertex's displacement.
  const sp = shell.geometry.attributes.position as THREE.BufferAttribute
  const shell0 = Float32Array.from(sp.array as ArrayLike<number>) // positions before fitting
  for (let i = 0; i < sp.count; i++) {
    const [d, bi, dv] = probe(sp.getX(i), sp.getY(i), sp.getZ(i))
    if (bi < 0) continue
    const pull = pullFor(d)
    if (pull > 0) move(sp, i, bi, pull, dv)
  }

  // Pass 2 — every other layer (panels, armour, stitching, accents, zip) moves
  // with the SHELL right next to it: its displacement is interpolated from the
  // nearest original shell vertices (inverse-distance weighted). Each detail
  // therefore keeps exactly its authored offset from the shell.
  // (Previously each detail borrowed the pull of its nearest BODY vertex. Around
  // the zip opening, collar and hips that is a different body point than the one
  // the shell above it used, so details sank under the shell in places and stood
  // up to 3 cm proud of it in others — the floating zip and protruding panels.)
  const shellGrid = new Map<number, number[]>()
  const cell = 0.02
  for (let i = 0; i < sp.count; i++) {
    const k = key(Math.floor(shell0[i * 3] / cell), Math.floor(shell0[i * 3 + 1] / cell), Math.floor(shell0[i * 3 + 2] / cell))
    const l = shellGrid.get(k)
    if (l) l.push(i)
    else shellGrid.set(k, [i])
  }
  const K = 6
  const bestI = new Int32Array(K), bestD = new Float64Array(K)
  for (const m of meshes) {
    if (m === shell) continue
    const pos = m.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      bestD.fill(Infinity)
      bestI.fill(-1)
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell)
      for (let ring = 1; ring <= 4; ring++) {
        for (let dx = -ring; dx <= ring; dx++)
          for (let dy = -ring; dy <= ring; dy++)
            for (let dz = -ring; dz <= ring; dz++) {
              if (ring > 1 && Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < ring) continue
              const list = shellGrid.get(key(cx + dx, cy + dy, cz + dz))
              if (!list) continue
              for (const si of list) {
                const ex = shell0[si * 3] - x, ey = shell0[si * 3 + 1] - y, ez = shell0[si * 3 + 2] - z
                const d2 = ex * ex + ey * ey + ez * ez
                if (d2 >= bestD[K - 1]) continue
                let j = K - 1
                while (j > 0 && bestD[j - 1] > d2) { bestD[j] = bestD[j - 1]; bestI[j] = bestI[j - 1]; j-- }
                bestD[j] = d2
                bestI[j] = si
              }
            }
        if (bestI[K - 1] >= 0 && bestD[K - 1] < (ring * cell) ** 2) break
      }
      if (bestI[0] < 0) continue // no shell nearby (cannot happen on these templates): leave as authored
      let wx = 0, wy = 0, wz = 0, ws = 0
      for (let j = 0; j < K; j++) {
        const si = bestI[j]
        if (si < 0) break
        const w = 1 / (Math.sqrt(bestD[j]) + 1e-4)
        wx += (sp.getX(si) - shell0[si * 3]) * w
        wy += (sp.getY(si) - shell0[si * 3 + 1]) * w
        wz += (sp.getZ(si) - shell0[si * 3 + 2]) * w
        ws += w
      }
      pos.setXYZ(i, x + wx / ws, y + wy / ws, z + wz / ws)
    }
  }
  for (const m of meshes) {
    ;(m.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
    m.geometry.computeBoundingBox()
    m.geometry.computeBoundingSphere()
  }
}

/** Push any vertex closer to the body than `min` (above height `fromY`) out to
 *  `min`, along the body's normal — e.g. a stretched boot shaft that must wrap
 *  the calf and the trouser leg instead of sinking into them. */
export function ensureClearance(meshes: THREE.Mesh[], body: THREE.Mesh, min: number, fromY: number) {
  const g = gridFor(body.geometry)
  if (!g.nor) return
  for (const m of meshes) {
    const pos = m.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      if (y < fromY) continue
      const [dv, bi] = nearest(g, x, y, z)
      if (bi < 0) continue
      const dp = g.nor.getX(bi) * (x - g.pos.getX(bi)) + g.nor.getY(bi) * (y - g.pos.getY(bi)) + g.nor.getZ(bi) * (z - g.pos.getZ(bi))
      const d = Math.min(dv, Math.abs(dp)) * (dp < 0 ? -1 : 1) // signed: negative = inside the body
      // ease in over the first 4 cm above fromY so there is no step
      const want = min * Math.min(1, (y - fromY) / 0.04)
      if (d >= want) continue
      const push = want - d
      pos.setXYZ(i, x + g.nor.getX(bi) * push, y + g.nor.getY(bi) * push, z + g.nor.getZ(bi) * push)
    }
    pos.needsUpdate = true
    m.geometry.computeBoundingBox()
    m.geometry.computeBoundingSphere()
  }
}

/** A lookup for the body vertex nearest to a bind-space point: (x, y, z) →
 *  [distance, vertex index] (index −1 when nothing is within ~12 cm). */
export function nearestBodyVertex(body: THREE.Mesh): (x: number, y: number, z: number) => [number, number] {
  const g = gridFor(body.geometry)
  return (x, y, z) => nearest(g, x, y, z)
}
