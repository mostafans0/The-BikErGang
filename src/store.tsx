import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/auth'
import { getProduct } from '@/data/catalog'
import {
  addLine,
  addManyLines,
  changeVariant,
  lineKey,
  loadCart,
  matchInCart,
  MAX_QTY,
  saveCart,
  variantProblem,
  type AddManyResult,
  type AddResult,
  type CartLine,
  type CartLineInput,
  type CartMatch,
} from '@/features/shop/cart'
import { api, ApiError, type CartItem, type ServerCart } from '@/lib/api'

// The cart has two homes:
//  * a GUEST (signed out) keeps it in localStorage (`bg.cart.v2`), as before;
//  * a SIGNED-IN rider's cart is the server cart in PostgreSQL (/api/cart).
//    Every change is applied to the screen at once (optimistic) and sent to the
//    API in order; when the queue is empty the store adopts the server's cart,
//    so quantities and prices always end up as the server computed them. If a
//    request fails, the store reloads the server cart and raises a notice.
// On sign-in the guest cart is merged into the account ONCE, then cleared.
// Lines the server cannot accept without guessing (no size / colour chosen)
// stay in this browser as `unsavedLines` until the rider picks one.
// The Fitting Room's outfit is separate: trying gear on never touches the cart.

export type CartNotice = { tone: 'success' | 'error' | 'info'; message: string }
export type CartTotals = { subtotal: number; currency: string }

type StoreState = {
  /** Cart lines, one per product variant (slug + colour + size). */
  cart: CartLine[]
  wishlist: string[]
  cartCount: number
  /** 'server' when the cart shown is the signed-in rider's PostgreSQL cart. */
  cartSource: 'guest' | 'server'
  /** True while changes are still being saved / the server cart is loading. */
  cartSyncing: boolean
  /** Server-computed subtotal (signed in only; null for a guest cart). */
  cartTotals: CartTotals | null
  /** Guest lines that could not move into the account cart (missing size/colour). */
  unsavedLines: CartLine[]
  /** Give an unsaved line its missing colour/size; once complete it is saved to the account. */
  completeUnsavedLine: (key: string, color?: string, size?: string) => void
  discardUnsavedLine: (key: string) => void
  /** Background-sync messages (merge result, failed save) for the UI to show once. */
  cartNotice: CartNotice | null
  dismissCartNotice: () => void
  /** Explicit add: the same variant increases its quantity. */
  addToCart: (input: CartLineInput) => AddResult
  /** Bulk add (outfits): variants already in the cart are skipped, never increased. */
  addManyToCart: (inputs: CartLineInput[]) => AddManyResult
  setLineQuantity: (key: string, qty: number) => void
  setLineVariant: (key: string, color?: string, size?: string) => void
  removeLine: (key: string) => void
  clearCart: () => void
  /** With no colour/size: is ANY variant of the product in the cart? Otherwise: that exact variant. */
  isInCart: (slug: string, color?: string, size?: string) => boolean
  cartMatch: (slug: string, color?: string, size?: string) => CartMatch
  toggleWishlist: (slug: string) => void
  isWishlisted: (slug: string) => boolean
}

const StoreContext = createContext<StoreState | null>(null)

function usePersistentState<T>(key: string, initial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key)
      return stored ? (JSON.parse(stored) as T) : initial
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* ignore quota / private-mode errors */
    }
  }, [key, value])
  return [value, setValue]
}

/** A server cart line → the store's line shape. */
function fromServer(i: CartItem): CartLine {
  const color = i.color ?? undefined
  const size = i.size ?? undefined
  return { key: lineKey(i.productSlug, color, size), slug: i.productSlug, color, size, qty: i.quantity, id: i.id, unitPrice: i.unitPrice, lineTotal: i.lineTotal }
}

/** Optimistic line totals: the server's unit price when known, else the catalog's. */
function reprice(lines: CartLine[]): CartLine[] {
  return lines.map((l) => {
    const unit = l.unitPrice ?? getProduct(l.slug)?.price ?? null
    return { ...l, unitPrice: unit, lineTotal: unit === null ? null : unit * l.qty }
  })
}

const errorText = (e: unknown) =>
  e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Could not reach the server.'

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const { user, sessionEnded } = useAuth()
  // undefined = still checking the session; null = signed out.
  const userId = user === undefined ? undefined : (user?.id ?? null)

  const [cart, setCart] = useState<CartLine[]>(loadCart)
  const [cartSource, setCartSource] = useState<'guest' | 'server'>('guest')
  const [cartTotals, setCartTotals] = useState<CartTotals | null>(null)
  const [cartSyncing, setCartSyncing] = useState(false)
  const [unsavedLines, setUnsavedLines] = useState<CartLine[]>([])
  const [cartNotice, setCartNotice] = useState<CartNotice | null>(null)
  const [wishlist, setWishlist] = usePersistentState<string[]>('bg.wishlist', [])

  // Actions compute the next cart from this ref (not a setState updater) so they
  // can return a result synchronously, and so several calls in one tick chain.
  const cartRef = useRef(cart)
  const commit = useCallback((next: CartLine[]) => {
    cartRef.current = next
    setCart(next)
  }, [])

  // ---- server sync machinery ---------------------------------------------------
  const remote = useRef(false) // mirrors cartSource === 'server' for use inside callbacks
  const generation = useRef(0) // bumped on every sign-in / sign-out: late responses are ignored
  const queue = useRef<Promise<void>>(Promise.resolve())
  const pending = useRef(0)
  const latest = useRef<ServerCart | null>(null) // last cart the server returned
  const stale = useRef(false) // a request failed or returned no cart: reload when idle
  const unsavedRef = useRef<CartLine[]>([])
  const merges = useRef(new Map<string, Promise<void>>()) // one guest-cart merge per signed-in user

  const adopt = useCallback(
    (sc: ServerCart) => {
      latest.current = sc
      commit(sc.items.map(fromServer))
      setCartTotals({ subtotal: sc.subtotal, currency: sc.currency })
    },
    [commit],
  )

  const setUnsaved = useCallback((lines: CartLine[]) => {
    unsavedRef.current = lines
    setUnsavedLines(lines)
    saveCart(lines) // while signed in, the guest storage holds only these
  }, [])

  /** Queue one API call; calls run strictly in order. When the queue drains the
   *  store shows the server's cart (reloading it if anything went wrong). */
  const enqueue = useCallback(
    (op: () => Promise<ServerCart | null>) => {
      const gen = generation.current
      pending.current++
      setCartSyncing(true)
      queue.current = queue.current.then(async () => {
        if (gen !== generation.current) return
        try {
          const sc = await op()
          if (gen !== generation.current) return
          if (sc) latest.current = sc
          else stale.current = true
        } catch (e) {
          if (gen !== generation.current) return
          stale.current = true
          if (e instanceof ApiError && e.status === 401) {
            sessionEnded()
            return
          }
          setCartNotice({ tone: 'error', message: `Your cart could not be updated: ${errorText(e)}` })
        } finally {
          if (gen === generation.current && --pending.current === 0) {
            try {
              if (stale.current || !latest.current) latest.current = await api.get<ServerCart>('/api/cart')
              stale.current = false
              if (gen === generation.current && pending.current === 0) adopt(latest.current)
            } catch {
              /* keep what is on screen; the next change or page load retries */
            }
            if (gen === generation.current && pending.current === 0) setCartSyncing(false)
          }
        }
      })
    },
    [adopt, sessionEnded],
  )

  /** The server id of a line, looked up when the request RUNS (a line added a
   *  moment ago only gets its id once its POST has answered). */
  const idFor = (key: string) => {
    const it = latest.current?.items.find((i) => lineKey(i.productSlug, i.color ?? undefined, i.size ?? undefined) === key)
    return it?.id
  }

  // ---- sign-in / sign-out --------------------------------------------------------
  useEffect(() => {
    if (userId === undefined) return // session check still running: keep the guest view
    generation.current++
    const gen = generation.current
    pending.current = 0
    queue.current = Promise.resolve()
    latest.current = null
    stale.current = false

    if (userId === null) {
      // Signed out: back to this browser's guest cart. The next sign-in merges
      // whatever is added to it meanwhile.
      merges.current.clear()
      remote.current = false
      setCartSource('guest')
      setCartTotals(null)
      setCartSyncing(false)
      unsavedRef.current = []
      setUnsavedLines([])
      commit(loadCart())
      return
    }

    remote.current = true
    setCartSource('server')
    setCartSyncing(true)
    commit([])

    // Merge the guest cart into the account, once per user (StrictMode runs
    // this effect twice; both runs share the same merge).
    let merge = merges.current.get(userId)
    if (!merge) {
      merge = (async () => {
        const guest = loadCart()
        const keep: CartLine[] = []
        let saved = 0
        for (const line of guest) {
          if (variantProblem(line.slug, line.color, line.size)) {
            keep.push(line) // never invent a size or colour
            continue
          }
          try {
            await api.post('/api/cart/items', { productSlug: line.slug, color: line.color, size: line.size, quantity: line.qty })
            saved++
          } catch {
            keep.push(line) // rejected or offline: keep it rather than lose it
          }
        }
        saveCart(keep)
        unsavedRef.current = keep
        if (saved || keep.length) {
          const parts = []
          if (saved) parts.push(`${saved} item${saved === 1 ? '' : 's'} from this browser moved into your account cart`)
          if (keep.length) parts.push(`${keep.length} still need${keep.length === 1 ? 's' : ''} a size or colour (see your cart)`)
          setCartNotice({ tone: keep.length ? 'info' : 'success', message: parts.join('; ') + '.' })
        }
      })()
      merges.current.set(userId, merge)
    }

    void (async () => {
      try {
        await merge
        const sc = await api.get<ServerCart>('/api/cart')
        if (gen !== generation.current) return
        setUnsavedLines(unsavedRef.current)
        if (pending.current === 0) {
          adopt(sc)
          setCartSyncing(false)
        } else {
          latest.current = sc
        }
      } catch (e) {
        if (gen !== generation.current) return
        if (e instanceof ApiError && e.status === 401) {
          sessionEnded()
          return
        }
        setCartSyncing(false)
        setCartNotice({ tone: 'error', message: `Your cart could not be loaded: ${errorText(e)}` })
      }
    })()
  }, [userId, adopt, commit, sessionEnded])

  // A guest cart lives in localStorage; the account cart never does.
  useEffect(() => {
    if (cartSource === 'guest') saveCart(cart)
  }, [cart, cartSource])

  // ---- actions --------------------------------------------------------------------
  const addToCart = useCallback(
    (input: CartLineInput) => {
      if (remote.current) {
        const problem = variantProblem(input.slug, input.color, input.size)
        if (problem) return { status: 'invalid', reason: problem } as AddResult
      }
      const { lines, result } = addLine(cartRef.current, input)
      if (result.status === 'invalid') return result
      if (!remote.current) {
        commit(lines)
        return result
      }
      commit(reprice(lines))
      const { slug, color, size } = result.line
      const qty = input.qty === undefined ? 1 : Math.min(MAX_QTY, Math.max(1, Math.floor(input.qty)))
      enqueue(async () => (await api.post<{ cart: ServerCart }>('/api/cart/items', { productSlug: slug, color, size, quantity: qty })).cart)
      return result
    },
    [commit, enqueue],
  )

  const addManyToCart = useCallback(
    (inputs: CartLineInput[]) => {
      if (!remote.current) {
        const { lines, result } = addManyLines(cartRef.current, inputs)
        if (result.added.length) commit(lines)
        return result
      }
      // Account cart: pieces the server would refuse are reported up front.
      const ok = inputs.filter((i) => !variantProblem(i.slug, i.color, i.size))
      const { lines, result } = addManyLines(cartRef.current, ok)
      result.invalid.push(...inputs.filter((i) => !ok.includes(i)))
      if (result.added.length) {
        commit(reprice(lines))
        const items = result.added.map((l) => ({ productSlug: l.slug, color: l.color, size: l.size }))
        // ONE request, ONE database transaction: all pieces or none.
        enqueue(async () => (await api.post<{ cart: ServerCart }>('/api/cart/outfit', { items })).cart)
      }
      return result
    },
    [commit, enqueue],
  )

  const removeLine = useCallback(
    (key: string) => {
      commit(cartRef.current.filter((l) => l.key !== key))
      if (!remote.current) return
      enqueue(async () => {
        const id = idFor(key)
        if (!id) return null
        await api.del(`/api/cart/items/${encodeURIComponent(id)}`)
        if (latest.current) latest.current = { ...latest.current, items: latest.current.items.filter((i) => i.id !== id) }
        return null
      })
    },
    [commit, enqueue],
  )

  const setLineQuantity = useCallback(
    (key: string, qty: number) => {
      const q = Math.floor(qty)
      if (q <= 0) return removeLine(key)
      const next = cartRef.current.map((l) => (l.key === key ? { ...l, qty: Math.min(MAX_QTY, q) } : l))
      if (!remote.current) return commit(next)
      commit(reprice(next))
      enqueue(async () => {
        const id = idFor(key)
        if (!id) return null
        return (await api.patch<{ cart: ServerCart }>(`/api/cart/items/${encodeURIComponent(id)}`, { quantity: Math.min(MAX_QTY, q) })).cart
      })
    },
    [commit, enqueue, removeLine],
  )

  const setLineVariant = useCallback(
    (key: string, color?: string, size?: string) => {
      const next = changeVariant(cartRef.current, key, color, size)
      if (!remote.current) return commit(next)
      const line = cartRef.current.find((l) => l.key === key)
      if (!line || variantProblem(line.slug, color, size)) return // the server cart only holds complete variants
      commit(reprice(next))
      enqueue(async () => {
        const id = idFor(key)
        if (!id) return null
        // Into a variant already in the cart → the server merges the two lines.
        return (await api.patch<{ cart: ServerCart }>(`/api/cart/items/${encodeURIComponent(id)}`, { color, size })).cart
      })
    },
    [commit, enqueue],
  )

  const clearCart = useCallback(() => {
    commit([])
    if (!remote.current) return
    enqueue(async () => {
      await api.del('/api/cart')
      return null
    })
  }, [commit, enqueue])

  const completeUnsavedLine = useCallback(
    (key: string, color?: string, size?: string) => {
      const line = unsavedRef.current.find((l) => l.key === key)
      if (!line) return
      const updated: CartLine = { ...line, key: lineKey(line.slug, color, size), color, size }
      if (variantProblem(updated.slug, updated.color, updated.size) || !remote.current) {
        setUnsaved(unsavedRef.current.map((l) => (l.key === key ? updated : l)))
        return
      }
      // Complete now: move it into the account cart.
      setUnsaved(unsavedRef.current.filter((l) => l.key !== key))
      addToCart({ slug: updated.slug, color: updated.color, size: updated.size, qty: updated.qty })
    },
    [addToCart, setUnsaved],
  )
  const discardUnsavedLine = useCallback(
    (key: string) => setUnsaved(unsavedRef.current.filter((l) => l.key !== key)),
    [setUnsaved],
  )

  const toggleWishlist = useCallback(
    (slug: string) => setWishlist((w) => (w.includes(slug) ? w.filter((s) => s !== slug) : [...w, slug])),
    [setWishlist],
  )
  const dismissCartNotice = useCallback(() => setCartNotice(null), [])

  const value = useMemo<StoreState>(
    () => ({
      cart,
      wishlist,
      cartCount: cart.reduce((sum, l) => sum + l.qty, 0),
      cartSource,
      cartSyncing,
      // While changes are in flight, show the optimistic sum of the line totals
      // (server unit prices); once idle it is exactly the server's subtotal.
      cartTotals:
        cartSource === 'server' && cartTotals
          ? cartSyncing
            ? { ...cartTotals, subtotal: cart.reduce((s, l) => s + (l.lineTotal ?? 0), 0) }
            : cartTotals
          : null,
      unsavedLines,
      completeUnsavedLine,
      discardUnsavedLine,
      cartNotice,
      dismissCartNotice,
      addToCart,
      addManyToCart,
      setLineQuantity,
      setLineVariant,
      removeLine,
      clearCart,
      isInCart: (slug, color, size) =>
        color === undefined && size === undefined
          ? cart.some((l) => l.slug === slug)
          : cart.some((l) => l.key === lineKey(slug, color, size)),
      cartMatch: (slug, color, size) => matchInCart(cart, slug, color, size),
      toggleWishlist,
      isWishlisted: (slug: string) => wishlist.includes(slug),
    }),
    [cart, wishlist, cartSource, cartSyncing, cartTotals, unsavedLines, completeUnsavedLine, discardUnsavedLine, cartNotice, dismissCartNotice, addToCart, addManyToCart, setLineQuantity, setLineVariant, removeLine, clearCart, toggleWishlist],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreState {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used within StoreProvider')
  return ctx
}
