import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getProduct } from '@/data/catalog'
import { formatPrice } from '@/lib/money'
import { Stars } from '@/components/Stars'
import { EmptyState } from '@/components/EmptyState'
import { useStore } from '@/store'
import { useToast } from '@/components/Toast'
import { describeAdd } from '@/features/shop/cart'
import { canTryOn, tryOnUrl } from '@/features/shop/tryOn'

export default function ProductDetail() {
  const { slug } = useParams<{ slug: string }>()
  const product = slug ? getProduct(slug) : undefined
  const { addToCart, cartMatch, cart, toggleWishlist, isWishlisted } = useStore()
  const notify = useToast()
  const [size, setSize] = useState<string | null>(null)
  // Colour: null = the default (first) colourway, so the picker needs no effect
  // to reset when navigating between products.
  const [colorChoice, setColorChoice] = useState<string | null>(null)
  const [qty, setQty] = useState(1)
  const [sizeError, setSizeError] = useState(false)

  if (!product) {
    return (
      <div className="mx-auto max-w-3xl px-5 py-16">
        <EmptyState
          title="Product not found"
          description="That product doesn't exist or may have been removed."
          actionLabel="Back to shop"
          actionHref="/shop"
          tone="error"
        />
      </div>
    )
  }

  const sizes = product.sizes.length ? product.sizes : ['One size']
  const hasSizes = product.sizes.length > 0
  const color = colorChoice && product.colors.includes(colorChoice) ? colorChoice : product.colors[0]
  // 'One size' is a display placeholder, not a real variant.
  const variantSize = hasSizes && size && product.sizes.includes(size) ? size : undefined
  const match = cartMatch(product.slug, color, variantSize)
  const inCartQty = cart.find((l) => l.slug === product.slug && l.color === color && l.size === variantSize)?.qty ?? 0
  const tryable = canTryOn(product)

  const add = () => {
    if (hasSizes && !variantSize) {
      setSizeError(true)
      notify({ tone: 'error', message: 'Choose a size first.' })
      return
    }
    const r = addToCart({ slug: product.slug, color, size: variantSize, qty, addedFrom: 'shop' })
    notify({
      tone: r.status === 'invalid' ? 'error' : 'success',
      message: describeAdd(r, product.name),
      action: r.status === 'invalid' ? undefined : { label: 'View cart', to: '/cart' },
    })
  }

  return (
    <div className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
      <Link to="/shop" className="text-sm font-bold text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]">
        ← Back to shop
      </Link>
      <div className="mt-7 grid gap-10 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="relative aspect-square bg-[var(--color-card)]">
          <img src={product.image} alt={product.name} className="h-full w-full object-cover" />
        </div>
        <div className="flex flex-col">
          <p className="eyebrow">
            {product.brand} · {product.category}
          </p>
          <h1 className="mt-3 font-heading text-4xl font-black tracking-tight sm:text-5xl">{product.name}</h1>
          <div className="mt-3">
            <Stars rating={product.rating} count={product.reviewCount} />
          </div>
          <p className="mt-4 font-mono text-xl">{formatPrice(product.price)}</p>
          <p className="mt-6 leading-7 text-[var(--color-muted-foreground)]">{product.description || product.shortDescription}</p>

          {product.colors.length > 0 && (
            <fieldset className="mt-7">
              <legend className="text-sm font-bold">
                Colour <span className="font-normal text-[var(--color-muted-foreground)]">· {color}</span>
              </legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {product.colors.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColorChoice(c)}
                    aria-pressed={color === c}
                    className="grid min-h-11 place-items-center border px-3 text-sm"
                    style={
                      color === c
                        ? { borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }
                        : { borderColor: 'var(--color-border)' }
                    }
                  >
                    {c}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <fieldset className="mt-7">
            <legend className="text-sm font-bold">Select size</legend>
            <div className="mt-3 flex flex-wrap gap-2">
              {sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSize(s)
                    setSizeError(false)
                  }}
                  aria-pressed={size === s}
                  className="grid min-h-11 min-w-11 place-items-center border px-3 text-sm"
                  style={
                    size === s
                      ? { borderColor: 'var(--color-primary)', background: 'var(--color-primary)', color: '#fff' }
                      : { borderColor: 'var(--color-border)' }
                  }
                >
                  {s}
                </button>
              ))}
            </div>
            {sizeError && (
              <p role="alert" className="mt-2 text-sm text-[var(--color-destructive)]">
                Choose a size to add this to your cart.
              </p>
            )}
          </fieldset>

          <div className="mt-7 flex items-center gap-3">
            <div className="flex items-center border border-[var(--color-border)]">
              <button type="button" aria-label="Decrease quantity" onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid size-12 place-items-center">
                −
              </button>
              <span className="w-8 text-center font-mono">{qty}</span>
              <button type="button" aria-label="Increase quantity" onClick={() => setQty((q) => Math.min(5, q + 1))} className="grid size-12 place-items-center">
                +
              </button>
            </div>
            <button type="button" onClick={add} className="btn-primary flex-1">
              {match === 'exact' ? 'Add another' : 'Add to cart'}
            </button>
            <button
              type="button"
              onClick={() => toggleWishlist(product.slug)}
              aria-pressed={isWishlisted(product.slug)}
              aria-label="Toggle wishlist"
              className="btn-secondary px-4"
              style={isWishlisted(product.slug) ? { color: 'var(--color-primary)' } : undefined}
            >
              {isWishlisted(product.slug) ? '♥' : '♡'}
            </button>
          </div>
          {/* Cart state for the selected variant. Never a stock claim — the
              catalogue has no availability data. */}
          {match !== 'none' && (
            <p role="status" className="mt-3 text-sm text-[var(--color-success)]">
              {match === 'exact' ? (
                <>
                  ✓ In your cart{inCartQty > 1 ? ` (${inCartQty})` : ''}
                  {variantSize || color ? ` — ${[color, variantSize ? `size ${variantSize}` : ''].filter(Boolean).join(', ')}` : ''}.{' '}
                </>
              ) : (
                <>In your cart in another size or colour. </>
              )}
              <Link to="/cart" className="underline underline-offset-2">
                View cart
              </Link>
            </p>
          )}
          {tryable && (
            <Link to={tryOnUrl(product.slug, color, variantSize)} className="btn-secondary mt-4 w-full">
              Try it on in the fitting room
            </Link>
          )}
        </div>
      </div>

      <section className="mt-16 grid gap-6 md:grid-cols-3">
        <div className="border border-[var(--color-border)] bg-[var(--color-card)] p-6">
          <h2 className="font-heading text-xl font-bold">Specifications</h2>
          <dl className="mt-5 flex flex-col gap-3 text-sm">
            {[
              ['Material', product.material],
              ['Protection', product.protection],
              ['Weight', product.weight],
              ['Warranty', product.warranty],
              ['Fit', product.fit],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-b border-[var(--color-border)] pb-3">
                <dt className="text-[var(--color-muted-foreground)]">{k}</dt>
                <dd className="text-right">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="border border-[var(--color-border)] bg-[var(--color-card)] p-6">
          <h2 className="font-heading text-xl font-bold">Compatibility</h2>
          <p className="mt-4 text-[var(--color-primary)]">{product.compatibility}</p>
          <p className="mt-3 text-sm leading-6 text-[var(--color-muted-foreground)]">
            Always confirm manufacturer specifications before purchase.
          </p>
        </div>
        <div className="border border-[var(--color-border)] bg-[var(--color-card)] p-6">
          <h2 className="font-heading text-xl font-bold">Suited for</h2>
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">
            {[...product.ridingStyles, ...product.weather].map((t) => (
              <li key={t} className="border border-[var(--color-border)] px-2.5 py-1 text-[var(--color-muted-foreground)]">
                {t}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  )
}
