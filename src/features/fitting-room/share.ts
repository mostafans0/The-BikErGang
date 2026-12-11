// Share an outfit by link: /fitting-room?look=<base64url JSON>.
// The payload holds ONLY product slugs, colour names and product sizes — never
// body measurements, photos, skin tone or anything personal:
//   { "v": 1, "i": [["<slug>", "<colour name>", "<size>"], ...] }
// Opening it wears those products on the recipient's OWN avatar (their
// measurements are untouched); unknown/unsupported products get the usual notice.
import type { WearRequest } from './session'

export type SharedPiece = { slug: string; colorName: string; size: string }

const MAX_PARAM = 1500
const MAX_ITEMS = 8
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,99}$/
const TEXT_RE = /^[\w &/+.'-]{0,40}$/

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fromBase64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(b64)
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

export function encodeLook(pieces: SharedPiece[]): string {
  return toBase64Url(JSON.stringify({ v: 1, i: pieces.slice(0, MAX_ITEMS).map((p) => [p.slug, p.colorName, p.size]) }))
}

/** Parse a ?look= value. Returns null when it is malformed (never throws). */
export function decodeLook(param: string): WearRequest[] | null {
  if (!param || param.length > MAX_PARAM || !/^[A-Za-z0-9_-]+$/.test(param)) return null
  try {
    const raw = JSON.parse(fromBase64Url(param)) as { v?: unknown; i?: unknown }
    if (raw?.v !== 1 || !Array.isArray(raw.i)) return null
    const out: WearRequest[] = []
    for (const entry of raw.i.slice(0, MAX_ITEMS)) {
      if (!Array.isArray(entry)) continue
      const [slug, color, size] = entry
      if (typeof slug !== 'string' || !SLUG_RE.test(slug)) continue
      out.push({
        slug,
        color: typeof color === 'string' && TEXT_RE.test(color) ? color : undefined,
        size: typeof size === 'string' && TEXT_RE.test(size) ? size : undefined,
      })
    }
    return out.length ? out : null
  } catch {
    return null
  }
}

/** Absolute share URL for the current site. */
export function lookShareUrl(pieces: SharedPiece[], origin = window.location.origin): string {
  return `${origin}/fitting-room?look=${encodeLook(pieces)}`
}

/** Copy text: the async Clipboard API, else a hidden-textarea fallback. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}
