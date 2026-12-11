// Client for the BikErGang API (server/). Every call sends the session cookie
// (`credentials: 'include'`) — the token itself is httpOnly, so this code never
// sees or stores it.
//
// In development Vite proxies /api to the API server (see vite.config.ts), so
// the browser talks to one origin. For a deployed frontend, set VITE_API_URL to
// the API's origin.
const BASE: string = import.meta.env.VITE_API_URL ?? ''

/** An error response from the API, in its standard shape. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** Per-field validation messages, e.g. { year: 'Year must be 1950 or later.' } */
  readonly fields: Record<string, string>

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.fields = fields
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check that the API is running and try again.')
  }
  if (res.status === 204) return undefined as T
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    /* non-JSON body (e.g. a proxy error page) — handled below */
  }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null)?.error
    throw new ApiError(
      res.status,
      e?.code ?? 'UNKNOWN',
      e?.message ?? (res.status >= 500 ? 'The server had a problem. Please try again.' : 'The request failed.'),
      e?.fields,
    )
  }
  return data as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: (path: string) => request<void>('DELETE', path),
}

// ---- resource types (mirror the API responses) -----------------------------
export type User = { id: string; email: string; name: string; createdAt: string }

export type Motorcycle = {
  id: string
  year: number
  make: string
  model: string
  category: string
  engineCc: number | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type OutfitItem = { slot: string; productSlug: string; colorName: string; size: string }
export type Outfit = {
  id: string
  name: string
  measurements: { heightCm: number; chestCm: number; waistCm: number; hipCm: number }
  scores: { fit: number; look: number; overall: number; grade: string }
  items: OutfitItem[]
  createdAt: string
  updatedAt: string
}

/** One line of the signed-in rider's cart, priced by the server. */
export type CartItem = {
  id: string
  productSlug: string
  name: string
  image: string | null
  color: string | null
  size: string | null
  quantity: number
  unitPrice: number | null
  lineTotal: number | null
  available: boolean
}
export type ServerCart = { items: CartItem[]; subtotal: number; currency: string; itemCount: number }
