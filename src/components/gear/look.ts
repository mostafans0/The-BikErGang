// Garment LOOK: turns a rigged template's authored materials into a specific
// product — per-part colour roles (shell / panel / accent / armour / stitching /
// metal hardware), a physically-based finish per material (leather, textile,
// Cordura, laminate, mesh …) and fine surface patterns (perforation, ripstop,
// carbon weave) drawn in the shader. The template's own normal + roughness maps
// are kept, so grain, seams and stitching relief survive any colour.
import * as THREE from 'three'
import type { ColorScheme, Finish } from '@/features/fitting-room/wearable'

export type Role = 'shell' | 'panel' | 'accent' | 'armor' | 'stitch' | 'hardware'

/** Which part of the garment a template material is (by its authored name). */
export function roleOf(materialName: string): Role {
  const n = materialName.toLowerCase()
  if (/chrome|gunmetal|hardware|zip|metal/.test(n)) return 'hardware'
  if (/stitch|piping|topstitch/.test(n)) return 'stitch'
  if (/accent|crimson|stretch/.test(n)) return 'accent'
  if (/armou?r|rubber|reinforce/.test(n)) return 'armor'
  if (/perforat|buff|panel/.test(n)) return 'panel'
  return 'shell'
}

// Pattern ids used by the shader patch.
const PAT = { none: 0, perforation: 1, ripstop: 2, carbon: 3, quilt: 4 } as const
type Pattern = keyof typeof PAT

type FinishParams = {
  roughness: number // multiplies the template roughness map
  clearcoat: number
  clearcoatRoughness: number
  sheen: number
  sheenRoughness: number
  pattern: Pattern
  patternScale: number // cells per metre
  patternStrength: number
}
const FINISH: Record<Finish, FinishParams> = {
  leather: { roughness: 0.74, clearcoat: 0.32, clearcoatRoughness: 0.42, sheen: 0, sheenRoughness: 0.5, pattern: 'none', patternScale: 0, patternStrength: 0 },
  goatskin: { roughness: 0.84, clearcoat: 0.16, clearcoatRoughness: 0.55, sheen: 0.1, sheenRoughness: 0.6, pattern: 'none', patternScale: 0, patternStrength: 0 },
  textile: { roughness: 1, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0.55, sheenRoughness: 0.72, pattern: 'none', patternScale: 0, patternStrength: 0 },
  cordura: { roughness: 1, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0.38, sheenRoughness: 0.8, pattern: 'ripstop', patternScale: 230, patternStrength: 0.035 },
  laminate: { roughness: 0.52, clearcoat: 0.72, clearcoatRoughness: 0.22, sheen: 0, sheenRoughness: 0.5, pattern: 'none', patternScale: 0, patternStrength: 0 },
  mesh: { roughness: 1, clearcoat: 0, clearcoatRoughness: 0.5, sheen: 0.4, sheenRoughness: 0.8, pattern: 'perforation', patternScale: 130, patternStrength: 0.62 },
  microfiber: { roughness: 0.9, clearcoat: 0.08, clearcoatRoughness: 0.6, sheen: 0.22, sheenRoughness: 0.7, pattern: 'none', patternScale: 0, patternStrength: 0 },
  // Painted shells = a diffuse paint base under ONE crisp clear coat. (A glossy
  // base plus a coat doubles the reflection and reads as chrome.)
  polycarbonate: { roughness: 0.55, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0, sheenRoughness: 0.5, pattern: 'none', patternScale: 0, patternStrength: 0 },
  abs: { roughness: 0.6, clearcoat: 0.85, clearcoatRoughness: 0.08, sheen: 0, sheenRoughness: 0.5, pattern: 'none', patternScale: 0, patternStrength: 0 },
  carbon: { roughness: 0.5, clearcoat: 1, clearcoatRoughness: 0.03, sheen: 0, sheenRoughness: 0.5, pattern: 'carbon', patternScale: 220, patternStrength: 0.55 },
  tpu: { roughness: 0.62, clearcoat: 0.25, clearcoatRoughness: 0.4, sheen: 0.1, sheenRoughness: 0.6, pattern: 'none', patternScale: 0, patternStrength: 0 },
}

// ---------------------------------------------------------------- colour roles
const ARMOR_DARK = '#25282d'
const ARMOR_LIGHTER = '#3b3f46'
const HARDWARE = '#5f646c' // brushed gunmetal (bright chrome blooms into a glowing stripe)

function lum(hex: string): number {
  const c = new THREE.Color(hex)
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b // linear
}

/** The colour each part takes for a product colourway. */
export function roleColor(role: Role, s: ColorScheme): string {
  switch (role) {
    case 'shell':
      return s.base
    case 'panel':
      // Two-tone products put the second colour on the big panels; single-colour
      // products get a quieter tone of the main colour.
      // …single-colour products paint them as shell: the template's inner panel
      // peeks through the shell in flecks, which must not read as a second colour.
      return s.twoTone ? s.accent : s.base
    case 'accent':
      // full second colour on two-tone products; a subtle tonal emblem otherwise
      return s.twoTone ? s.accent : mixHex(s.base, s.accent, 0.45)
    case 'armor':
      // a darker, harder tone of the garment (not a stark charcoal patch)
      return mixHex(s.base, lum(s.base) < 0.02 ? ARMOR_LIGHTER : ARMOR_DARK, 0.6)
    case 'stitch':
      // Thread is a quiet contrast, never a glowing line: mostly the main
      // colour, nudged toward the trim colour.
      // (its relief still reads through the normal map and the lighting)
      return s.twoTone ? mixHex(s.base, s.accent, 0.07) : mixHex(s.base, s.accent, 0.3)
    case 'hardware':
      return HARDWARE
  }
}
export function mixHex(a: string, b: string, t: number): string {
  return '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()
}

// -------------------------------------------- texture → luminance normaliser
// The template's base-colour textures are authored dark (black leather etc.).
// Multiplying them by a product colour keeps them dark, so instead we use the
// texture only as DETAIL: colour = product × (texel luminance / mean luminance).
const meanLumCache = new WeakMap<THREE.Texture, number>()
function srgbToLinear(v: number) {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
export function textureMeanLum(tex: THREE.Texture | null | undefined): number {
  if (!tex) return 1
  const hit = meanLumCache.get(tex)
  if (hit) return hit
  let mean = 0.18
  try {
    const img = tex.image as CanvasImageSource & { width: number; height: number }
    if (img && img.width) {
      const N = 32
      const cv = document.createElement('canvas')
      cv.width = N
      cv.height = N
      const ctx = cv.getContext('2d', { willReadFrequently: true })
      if (ctx) {
        ctx.drawImage(img, 0, 0, N, N)
        const d = ctx.getImageData(0, 0, N, N).data
        let sum = 0
        for (let i = 0; i < d.length; i += 4) {
          sum += 0.2126 * srgbToLinear(d[i] / 255) + 0.7152 * srgbToLinear(d[i + 1] / 255) + 0.0722 * srgbToLinear(d[i + 2] / 255)
        }
        mean = Math.max(0.01, sum / (N * N))
      }
    }
  } catch {
    /* cross-origin or not decoded yet — keep the default */
  }
  meanLumCache.set(tex, mean)
  return mean
}

// ---------------------------------------------------------- fabric scans ----
// Real scanned surfaces (CC0, ambientCG) give each material its own grain: the
// height map is bump-mapped (triplanar, in the garment's bind space — so it
// needs no UVs and sticks to the cloth), and the roughness map breaks up the
// highlight the way real leather grain or a weave does. See
// public/textures/fabric/README.md for sources.
type Scan = 'leather' | 'leather_fine' | 'weave' | 'nylon' | 'microfiber'
type Detail = { scan: Scan; tile: number; amp: number; tint: number; rough: number }
// tile = metres per repeat (a little larger than life so the grain still reads
// at fitting-room viewing distance); amp = bump height in metres; tint = how
// much the height shades the colour; rough = how much the scan drives roughness.
const DETAIL: Partial<Record<Finish, Detail>> = {
  leather: { scan: 'leather', tile: 0.16, amp: 0.0005, tint: 0.2, rough: 0.5 },
  goatskin: { scan: 'leather_fine', tile: 0.11, amp: 0.0005, tint: 0.18, rough: 0.6 },
  textile: { scan: 'weave', tile: 0.085, amp: 0.0005, tint: 0.3, rough: 0.5 },
  cordura: { scan: 'nylon', tile: 0.032, amp: 0.00022, tint: 0.3, rough: 0.5 }, // ~4.5 mm ripstop cells
  mesh: { scan: 'nylon', tile: 0.045, amp: 0.0003, tint: 0.3, rough: 0.5 },
  laminate: { scan: 'weave', tile: 0.07, amp: 0.00018, tint: 0.1, rough: 0.25 },
  microfiber: { scan: 'microfiber', tile: 0.12, amp: 0.0004, tint: 0.2, rough: 0.5 },
}
// Measured mean of each scan's maps, so a scan varies roughness / shade AROUND
// the finish's own level instead of shifting it.
const SCAN_ROUGH_MEAN: Record<Scan, number> = { leather: 0.529, leather_fine: 0.366, weave: 0.852, nylon: 0.534, microfiber: 0.794 }
const SCAN_HEIGHT_MEAN: Record<Scan, number> = { leather: 0.495, leather_fine: 0.533, weave: 0.651, nylon: 0.683, microfiber: 0.475 }

const scanCache = new Map<string, THREE.Texture>()
function scanTexture(scan: Scan, map: 'height' | 'rough'): THREE.Texture {
  const url = `/textures/fabric/${scan}_${map}.jpg`
  let t = scanCache.get(url)
  if (!t) {
    t = new THREE.TextureLoader().load(url)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.colorSpace = THREE.NoColorSpace // data, not colour
    t.anisotropy = 16 // stay sharp at the grazing angles of a body's sides
    scanCache.set(url, t)
  }
  return t
}

// ------------------------------------------------------------- cloth folds ---
/** A place where the fabric bunches: folds run across `axis` around `center`
 *  (bind space), fading out over `radius`. */
export type FoldZone = { center: THREE.Vector3; axis: THREE.Vector3; radius: number; gain: number }
export type Folds = { zones: FoldZone[]; amp: number; wavelength: number }
const MAX_FOLDS = 8

/** How a material creases: leather makes few, broad, shallow folds; laminate
 *  shells make deep sharp ones; knit base layers barely crease. */
export function foldStyle(finish: Finish): { amp: number; wavelength: number } | null {
  switch (finish) {
    case 'leather': return { amp: 0.0011, wavelength: 0.05 }
    case 'goatskin': return { amp: 0.0008, wavelength: 0.03 }
    case 'textile': return { amp: 0.0017, wavelength: 0.038 }
    case 'cordura': return { amp: 0.0016, wavelength: 0.042 }
    case 'mesh': return { amp: 0.0015, wavelength: 0.036 }
    case 'laminate': return { amp: 0.0024, wavelength: 0.046 }
    case 'microfiber': return { amp: 0.0008, wavelength: 0.03 }
    default: return null // hard shells don't crease
  }
}

// ----------------------------------------------------------- shader patch ----
// Adds: texture-as-detail colouring + object-space procedural patterns with
// distance fade (patterns blend to their average tone before they can alias).
function patchGearShader(mat: THREE.MeshPhysicalMaterial, lumNorm: number, pattern: Pattern, scale: number, strength: number, folds?: Folds, detail?: Detail) {
  const zones = folds?.zones.slice(0, MAX_FOLDS) ?? []
  const pad = <T,>(list: T[], fill: T) => list.concat(Array(MAX_FOLDS - list.length).fill(fill))
  const uniforms = {
    uDetOn: { value: detail ? 1 : 0 },
    uDetH: { value: detail ? scanTexture(detail.scan, 'height') : null },
    uDetR: { value: detail ? scanTexture(detail.scan, 'rough') : null },
    uDetScale: { value: detail ? 1 / detail.tile : 1 },
    uDetAmp: { value: detail?.amp ?? 0 },
    uDetTint: { value: detail?.tint ?? 0 },
    uDetRough: { value: detail?.rough ?? 0 },
    uDetRMean: { value: detail ? SCAN_ROUGH_MEAN[detail.scan] : 0.5 },
    uDetHMean: { value: detail ? SCAN_HEIGHT_MEAN[detail.scan] : 0.5 },
    uFoldCount: { value: zones.length },
    uFoldC: { value: pad(zones.map((z) => new THREE.Vector4(z.center.x, z.center.y, z.center.z, z.radius)), new THREE.Vector4()) },
    uFoldA: { value: pad(zones.map((z) => new THREE.Vector4(z.axis.x, z.axis.y, z.axis.z, z.gain)), new THREE.Vector4()) },
    uFoldAmp: { value: folds?.amp ?? 0 },
    uFoldK: { value: folds ? (Math.PI * 2) / folds.wavelength : 0 },
    uLumNorm: { value: lumNorm },
    uPattern: { value: PAT[pattern] },
    uPatScale: { value: scale },
    uPatStrength: { value: strength },
  }
  mat.userData.gearUniforms = uniforms
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGearPos;\nvarying vec3 vGearN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGearPos = position;\nvGearN = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uLumNorm; uniform float uPattern; uniform float uPatScale; uniform float uPatStrength;
varying vec3 vGearPos; varying vec3 vGearN;
uniform int uFoldCount; uniform vec4 uFoldC[8]; uniform vec4 uFoldA[8]; uniform float uFoldAmp; uniform float uFoldK;
uniform float uDetOn; uniform sampler2D uDetH; uniform sampler2D uDetR; uniform float uDetScale; uniform float uDetAmp; uniform float uDetTint; uniform float uDetRough; uniform float uDetRMean; uniform float uDetHMean;
float gDetH = 0.5; float gDetR = 0.5; // scanned height / roughness at this fragment (triplanar)
void gearSampleDetail() {
  if (uDetOn < 0.5) return;
  vec3 w = pow(abs(normalize(vGearN)), vec3(4.0)); w /= (w.x + w.y + w.z);
  vec3 q = vGearPos * uDetScale;
  gDetH = w.x * texture2D(uDetH, q.zy).r + w.y * texture2D(uDetH, q.xz).r + w.z * texture2D(uDetH, q.xy).r;
  gDetR = w.x * texture2D(uDetR, q.zy).r + w.y * texture2D(uDetR, q.xz).r + w.z * texture2D(uDetR, q.xy).r;
}
float gearHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gearNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gearHash(i), gearHash(i + vec3(1,0,0)), f.x), mix(gearHash(i + vec3(0,1,0)), gearHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(gearHash(i + vec3(0,0,1)), gearHash(i + vec3(1,0,1)), f.x), mix(gearHash(i + vec3(0,1,1)), gearHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// Cloth height field (metres): compression folds that run across each zone's
// axis and wander with the weave, plus a faint all-over drape irregularity.
float gearFolds(vec3 p) {
  float h = 0.0;
  float wander = gearNoise(p * 11.0) * 5.0 + gearNoise(p * 31.0) * 1.2; // folds meander, never parallel rings
  for (int i = 0; i < 8; i++) {
    if (i >= uFoldCount) break;
    vec3 d = p - uFoldC[i].xyz;
    float w = exp(-dot(d, d) / (uFoldC[i].w * uFoldC[i].w));
    float s = dot(d, uFoldA[i].xyz) * uFoldK + wander;
    float ridge = 1.0 - abs(sin(s));            // sharp crease, round crest
    // real folds are sparse and broken: each one fades in and out along its length
    float brk = smoothstep(0.42, 0.72, gearNoise(p * 7.0 + float(i) * 3.7));
    h += uFoldA[i].w * w * ridge * ridge * brk;
  }
  h += 0.3 * (gearNoise(p * 6.0) - 0.5);          // soft drape
  return h * uFoldAmp;
}
float gearPattern() {
  if (uPattern < 0.5) return 1.0;
  vec3 an = abs(normalize(vGearN));
  vec2 pp = (an.x > an.y && an.x > an.z) ? vGearPos.yz : ((an.y > an.z) ? vGearPos.xz : vGearPos.xy);
  pp *= uPatScale;
  vec2 fw = fwidth(pp);
  float fade = 1.0 - smoothstep(0.18, 0.45, max(fw.x, fw.y)); // cells < ~3px → average tone
  float detail = 1.0; float meanTone = 1.0;
  if (uPattern < 1.5) {            // perforation holes
    float d = length(fract(pp) - 0.5);
    float w = max(fw.x, fw.y);
    float hole = 1.0 - smoothstep(0.2 - w, 0.2 + w, d);
    detail = 1.0 - uPatStrength * hole;
    meanTone = 1.0 - uPatStrength * 0.126;
  } else if (uPattern < 2.5) {     // ripstop grid
    vec2 g = fract(pp); vec2 w2 = fw * 1.2 + 0.02;
    vec2 l = smoothstep(vec2(0.0), w2, g) * smoothstep(vec2(0.0), w2, 1.0 - g);
    float line = 1.0 - min(l.x, l.y);
    detail = 1.0 - uPatStrength * line;
    meanTone = 1.0 - uPatStrength * 0.12;
  } else if (uPattern < 3.5) {     // 2x2 twill carbon weave
    vec2 c = floor(pp); vec2 f = fract(pp);
    float dir = mod(c.x + c.y, 2.0);
    float s = dir < 0.5 ? sin(f.x * 3.14159) : sin(f.y * 3.14159);
    detail = 1.0 - uPatStrength * (1.0 - s * 0.85);
    meanTone = 1.0 - uPatStrength * 0.46;
  } else {                         // quilting diamonds
    vec2 q = abs(fract(vec2(pp.x + pp.y, pp.x - pp.y) * 0.5) - 0.5);
    float seam = 1.0 - smoothstep(0.0, 0.06 + fw.x, min(q.x, q.y));
    detail = 1.0 - uPatStrength * seam;
    meanTone = 1.0 - uPatStrength * 0.1;
  }
  return mix(meanTone, detail, fade);
}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
  if (uFoldAmp > 0.0 || uDetOn > 0.5) {
    // Bump-map the cloth height field — folds + scanned grain (three's perturbNormalArb).
    float gh = (uFoldAmp > 0.0 ? gearFolds(vGearPos) : 0.0) + gDetH * uDetAmp;
    vec2 dH = vec2(dFdx(gh), dFdy(gh));
    vec3 sX = dFdx(-vViewPosition); vec3 sY = dFdy(-vViewPosition);
    vec3 r1 = cross(sY, normal); vec3 r2 = cross(normal, sX);
    float det = dot(sX, r1) * faceDirection;
    vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
    normal = normalize(abs(det) * normal - grad);
  }`,
      )
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        `#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
  if (uFoldAmp > 0.0 || uDetOn > 0.5) clearcoatNormal = normalize(mix(clearcoatNormal, normal, 0.75)); // the coat follows the folds + grain
#endif`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  float gearLum = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb *= clamp( gearLum * uLumNorm, 0.5, 1.55 );
#endif
  gearSampleDetail();
  diffuseColor.rgb *= gearPattern() * clamp(1.0 + (gDetH - uDetHMean) * 2.4 * uDetTint, 0.6, 1.4);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  if (uDetOn > 0.5) roughnessFactor = clamp(roughnessFactor * mix(1.0, gDetR / uDetRMean, uDetRough), 0.05, 1.0);`,
      )
  }
  mat.customProgramCacheKey = () => `gear-${pattern}-${zones.length ? 'folds' : 'flat'}-${detail ? 'scan' : 'plain'}`
}

/** A product-specific material built from a template material. */
export function gearMaterial(src: THREE.Material, role: Role, finish: Finish, scheme: ColorScheme, zones?: FoldZone[]): THREE.MeshPhysicalMaterial {
  const s = src as THREE.MeshStandardMaterial
  const m = new THREE.MeshPhysicalMaterial()
  // Keep the authored detail maps (grain, seams, stitch relief, AO).
  m.map = s.map ?? null
  m.normalMap = s.normalMap ?? null
  if (s.normalScale) m.normalScale.copy(s.normalScale)
  m.roughnessMap = s.roughnessMap ?? null
  m.metalnessMap = s.metalnessMap ?? null
  m.aoMap = s.aoMap ?? null
  // The template textures are small (512 px for jackets/trousers, 256 px for
  // gloves/boots) and shipped without anisotropic filtering, so on the sides of
  // the body — seen at a grazing angle — they smeared into a blur. 16x
  // anisotropic filtering keeps them as sharp as their resolution allows.
  for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) {
    if (t && t.anisotropy < 16) { t.anisotropy = 16; t.needsUpdate = true }
  }
  // The template's panel layer is authored as PERFORATED LEATHER: its colour,
  // normal and AO maps carry a grid of punched holes. Only leather garments
  // have those; on textile / Cordura / laminate jackets they showed as a dotted
  // rash over the yoke, shoulders and back. Drop those maps there (mesh jackets
  // get their own procedural perforation; other fabrics get the fabric scans).
  if (role === 'panel' && finish !== 'leather' && finish !== 'goatskin') {
    m.map = null
    m.normalMap = null
    m.aoMap = null
  }
  m.side = s.side
  const isHW = role === 'hardware'
  // Armour, stitching and hardware keep their own physical character whatever
  // the garment's main material is.
  const f: FinishParams =
    role === 'armor' ? FINISH.tpu
    : role === 'stitch' ? { ...FINISH.textile, pattern: 'none', sheen: 0.3 }
    : isHW ? { ...FINISH.polycarbonate, roughness: 0.55, clearcoat: 0 }
    : FINISH[finish]
  m.color.set(roleColor(role, scheme))
  m.metalness = isHW ? 1 : 0
  m.roughness = f.roughness
  m.clearcoat = f.clearcoat
  m.clearcoatRoughness = f.clearcoatRoughness
  m.sheen = f.sheen
  m.sheenRoughness = f.sheenRoughness
  m.sheenColor.set(mixHex(roleColor(role, scheme), '#ffffff', 0.35))
  m.envMapIntensity = isHW ? 0.9 : 1.0
  // Perforation reads on the big panels, not on trim/armour/hardware.
  const pattern: Pattern = (role === 'shell' || role === 'panel') ? f.pattern : 'none'
  // Cloth parts crease; armour, stitching and hardware don't.
  const cloth = role === 'shell' || role === 'panel' || role === 'accent'
  const style = cloth && zones?.length ? foldStyle(finish) : null
  patchGearShader(m, 1 / textureMeanLum(m.map), pattern, f.patternScale, f.patternStrength, style ? { zones: zones!, ...style } : undefined, cloth ? DETAIL[finish] : undefined)
  return m
}

/** A material for procedural gear (helmets, armour plates) — no template maps. */
export function solidGearMaterial(color: string, finish: Finish, opts: Partial<THREE.MeshPhysicalMaterialParameters> = {}): THREE.MeshPhysicalMaterial {
  const f = FINISH[finish]
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    metalness: 0,
    roughness: f.roughness,
    clearcoat: f.clearcoat,
    clearcoatRoughness: f.clearcoatRoughness,
    sheen: f.sheen,
    sheenRoughness: f.sheenRoughness,
    ...opts,
  })
  patchGearShader(m, 1, f.pattern, f.patternScale, f.patternStrength)
  return m
}
