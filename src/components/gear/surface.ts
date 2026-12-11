// Shared look for GENERATED (photo-reconstructed) gear: helmets, boots, trousers,
// jackets. Their colour comes from the product photo + the generator's vertex
// colours; this module supplies (1) the photo/vertex-colour blend and (2) how
// each material answers light.
import * as THREE from 'three'
import type { Finish } from '@/features/fitting-room/wearable'

export type Surface = { roughness: number; sheen: number; sheenRoughness: number; clearcoat: number; clearcoatRoughness: number }

/** Surface response per product material. Leather: firm, low-gloss coat.
 *  Textile / Cordura: fibre sheen, no coat. Laminate: wet-look coat. Mesh and
 *  base layers: matte. Helmet shells: ONE crisp clear coat over a diffuse paint
 *  (a glossy base plus a coat doubles the reflection and reads as chrome);
 *  carbon gets the deepest coat. */
export const SURFACE: Partial<Record<Finish, Surface>> = {
  leather: { roughness: 0.52, sheen: 0, sheenRoughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.45 },
  goatskin: { roughness: 0.6, sheen: 0.05, sheenRoughness: 0.6, clearcoat: 0.18, clearcoatRoughness: 0.55 },
  textile: { roughness: 0.86, sheen: 0.45, sheenRoughness: 0.72, clearcoat: 0, clearcoatRoughness: 0.5 },
  cordura: { roughness: 0.84, sheen: 0.38, sheenRoughness: 0.8, clearcoat: 0, clearcoatRoughness: 0.5 },
  laminate: { roughness: 0.42, sheen: 0, sheenRoughness: 0.5, clearcoat: 0.65, clearcoatRoughness: 0.22 },
  mesh: { roughness: 0.92, sheen: 0.3, sheenRoughness: 0.85, clearcoat: 0, clearcoatRoughness: 0.5 },
  microfiber: { roughness: 0.8, sheen: 0.28, sheenRoughness: 0.7, clearcoat: 0.05, clearcoatRoughness: 0.6 },
  polycarbonate: { roughness: 0.6, sheen: 0, sheenRoughness: 0.5, clearcoat: 0.55, clearcoatRoughness: 0.12 },
  abs: { roughness: 0.64, sheen: 0, sheenRoughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.16 },
  carbon: { roughness: 0.55, sheen: 0, sheenRoughness: 0.5, clearcoat: 0.85, clearcoatRoughness: 0.06 },
  tpu: { roughness: 0.66, sheen: 0.05, sheenRoughness: 0.6, clearcoat: 0.2, clearcoatRoughness: 0.4 },
}

/** Does this geometry carry a projected product photo? (photo UVs + a 4-channel
 *  colour whose alpha is the per-vertex photo weight — see jacket_fit.py /
 *  attach_photo.py.) */
export function hasPhoto(geo: THREE.BufferGeometry, map: THREE.Texture | null | undefined): map is THREE.Texture {
  return !!map && !!geo.attributes.uv && geo.attributes.color?.itemSize === 4
}

/** Make `mat` show the product PHOTO where the photo saw the surface and the
 *  generator's vertex colours elsewhere: colour = mix(vertex colour, photo, w),
 *  w = vertex-colour alpha. (Three.js would otherwise MULTIPLY map × vertex
 *  colour everywhere, tinting the photo.) */
export function applyPhotoBlend(mat: THREE.MeshPhysicalMaterial, photo: THREE.Texture) {
  photo.anisotropy = 16
  photo.colorSpace = THREE.SRGBColorSpace
  mat.map = photo
  mat.vertexColors = true
  mat.color.set(0xffffff)
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', '')
      .replace(
        '#include <color_fragment>',
        `#ifdef USE_MAP
          vec3 photoTexel = texture2D( map, vMapUv ).rgb;
          diffuseColor.rgb *= mix( vColor.rgb, photoTexel, clamp( vColor.a, 0.0, 1.0 ) );
        #else
          diffuseColor.rgb *= vColor.rgb;
        #endif`,
      )
      // A studio product photo already CONTAINS the studio's reflections and
      // highlights. Lighting a photographed surface with a full clear coat and
      // specular on top lights it twice (helmets read as glass / chrome). So where
      // the photo is shown, damp the coat and the specular reflection in
      // proportion to the photo weight; surfaces the photo never saw keep the
      // material's full response.
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        float photoW = clamp( vColor.a, 0.0, 1.0 );
        #ifdef USE_CLEARCOAT
          material.clearcoat *= ( 1.0 - 0.75 * photoW );
        #endif
        material.specularColor *= ( 1.0 - 0.5 * photoW );
        material.specularF90 *= ( 1.0 - 0.5 * photoW );`,
      )
  }
  mat.customProgramCacheKey = () => 'garment-photo-blend'
  mat.needsUpdate = true
}
