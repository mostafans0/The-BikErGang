// Links between the shop and the Fitting Room. The query-param contract read by
// src/components/FittingRoom.tsx:
//   /fitting-room?try=<slug>&color=<colour name>&size=<size>   wear one product
//   /fitting-room?wear=<slug>,<slug>,...                        wear several (from the cart)
//   /fitting-room?outfit=<saved outfit id>                      load a saved outfit
//   /fitting-room?look=<base64url JSON>                         a shared look (see fitting-room/share.ts)
// After applying them the fitting room replaces them with `?from=<slug>` (only
// for ?try) so a refresh does not re-apply them but "Back to product" survives.
import { isCurated } from '@/data/curated'

type Tryable = { slug: string; name: string; category: string }

/** Can the avatar wear it? The fitting room's wardrobe is exactly the curated set. */
export const canTryOn = (p: Tryable): boolean => isCurated(p)

export function tryOnUrl(slug: string, color?: string, size?: string): string {
  const q = new URLSearchParams({ try: slug })
  if (color) q.set('color', color)
  if (size) q.set('size', size)
  return `/fitting-room?${q.toString()}`
}

export function wearUrl(slugs: string[]): string {
  // Commas are kept readable; slugs never contain them.
  return `/fitting-room?wear=${[...new Set(slugs)].map(encodeURIComponent).join(',')}`
}

export const outfitUrl = (id: string): string => `/fitting-room?outfit=${encodeURIComponent(id)}`
