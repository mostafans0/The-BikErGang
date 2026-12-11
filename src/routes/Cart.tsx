import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getProduct } from '@/data/catalog'
import { formatPrice } from '@/lib/money'
import { EmptyState } from '@/components/EmptyState'
import { useStore } from '@/store'
import { canTryOn, wearUrl } from '@/features/shop/tryOn'

export default function Cart() {
  const {
    cart,
    setLineQuantity,
    setLineVariant,
    removeLine,
    clearCart,
    cartSource,
    cartSyncing,
    cartTotals,
    unsavedLines,
    completeUnsavedLine,
    discardUnsavedLine,
  } = useStore()
  const [placed, setPlaced] = useState(false)

  // Lines whose product no longer resolves are ignored (the store already drops
  // unknown slugs on load; this is a second guard).
  const lines = cart.flatMap((line) => {
    const product = getProduct(line.slug)
    return product ? [{ line, product }] : []
  })

  // Signed in: the subtotal the SERVER computed from the catalog. Guest: summed here.
  const subtotal = cartTotals ? cartTotals.subtotal : lines.reduce((sum, l) => sum + l.product.price * l.line.qty, 0)
  const unsaved = unsavedLines.flatMap((line) => {
    const product = getProduct(line.slug)
    return product ? [{ line, product }] : []
  })
  const status =
    cartSource === 'server' ? (
      <p className="mt-2 text-sm text-[var(--color-muted-foreground)]" role="status">
        {cartSyncing ? 'Syncing with your account…' : 'Saved to your account — it follows you to any device you sign in on.'}
      </p>
    ) : null
  // Guest lines that could not move into the account cart: they need a colour or size first.
  const unsavedBlock =
    unsaved.length > 0 ? (
      <section aria-labelledby="unsaved-title" className="mt-8 border border-[var(--color-primary)] bg-[var(--color-card)] p-4">
        <h2 id="unsaved-title" className="font-heading text-lg font-bold">
          Not saved to your account yet
        </h2>
        <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
          These were in your cart before you signed in. Choose the missing colour or size to move each one into your account cart.
        </p>
        <ul className="mt-4 flex flex-col gap-3">
          {unsaved.map(({ line, product }) => (
            <li key={line.key} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 font-bold">
                {product.name} <span className="font-normal text-[var(--color-muted-foreground)]">× {line.qty}</span>
              </span>
              {product.colors.length > 0 && (
                <label className="flex items-center gap-2 text-xs">
                  Colour
                  <select
                    value={line.color ?? ''}
                    onChange={(e) => completeUnsavedLine(line.key, e.target.value || undefined, line.size)}
                    className="border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 text-sm"
                  >
                    {!line.color && <option value="">Choose…</option>}
                    {product.colors.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {product.sizes.length > 0 && (
                <label className="flex items-center gap-2 text-xs">
                  Size
                  <select
                    value={line.size ?? ''}
                    onChange={(e) => completeUnsavedLine(line.key, line.color, e.target.value || undefined)}
                    className="border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 text-sm"
                  >
                    {!line.size && <option value="">Choose…</option>}
                    {product.sizes.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                onClick={() => discardUnsavedLine(line.key)}
                className="text-xs text-[var(--color-muted-foreground)] underline hover:text-[var(--color-destructive)]"
              >
                Discard
              </button>
            </li>
          ))}
        </ul>
      </section>
    ) : null
  const missingSize = lines.some((l) => l.product.sizes.length > 0 && !l.line.size)
  // Cart → fitting room: only products the avatar can wear go in the link.
  const tryable = lines.filter((l) => canTryOn(l.product)).map((l) => l.product.slug)

  if (placed) {
    return (
      <div className="mx-auto max-w-3xl px-5 py-20">
        <div role="status" className="technical-grid border border-[var(--color-primary)] bg-[var(--color-card)] p-10 text-center">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-[var(--color-primary)] text-2xl text-white">✓</div>
          <h1 className="section-title mt-5">Demo order placed.</h1>
          <p className="mt-3 text-[var(--color-muted-foreground)]">
            Thanks for shopping with The BikErGang. This is a demo checkout — no payment was taken.
          </p>
          <Link to="/shop" className="btn-primary mt-7">
            Keep shopping
          </Link>
        </div>
      </div>
    )
  }

  if (lines.length === 0) {
    return (
      <div className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
        <h1 className="section-title">Your cart.</h1>
        {status}
        {unsavedBlock}
        <div className="mt-8">
          <EmptyState
            title="Your cart is empty"
            description="Add gear to start building your next ride."
            actionLabel="Browse products"
            actionHref="/shop"
          />
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
      <h1 className="section-title">Your cart.</h1>
      {status}
      {unsavedBlock}
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_22rem]">
        <ul className="flex flex-col gap-4">
          {lines.map(({ line, product }) => (
            <li
              key={line.key}
              className="grid grid-cols-[88px_1fr_auto] gap-4 border border-[var(--color-border)] bg-[var(--color-card)] p-4"
            >
              <img src={product.image} alt="" className="aspect-square w-full object-cover" />
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-widest text-[var(--color-muted-foreground)]">{product.category}</p>
                <Link to={`/product/${product.slug}`} className="mt-1 block font-heading text-lg font-bold">
                  {product.name}
                </Link>
                <p className="mt-2 font-mono text-sm">
                  {formatPrice(line.unitPrice ?? product.price)}
                  {line.qty > 1 && (
                    <span className="text-[var(--color-muted-foreground)]">
                      {' '}× {line.qty} = {formatPrice(line.lineTotal ?? (line.unitPrice ?? product.price) * line.qty)}
                    </span>
                  )}
                </p>
                {/* Variant: colour and size are part of the line's identity; changing
                    one into a variant that is already in the cart merges the two lines. */}
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[var(--color-muted-foreground)]">
                  {product.colors.length > 0 && (
                    <label className="flex items-center gap-2">
                      Colour
                      <select
                        value={line.color ?? ''}
                        onChange={(e) => setLineVariant(line.key, e.target.value || undefined, line.size)}
                        className="border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 text-sm text-[var(--color-foreground)]"
                      >
                        {!line.color && <option value="">Choose…</option>}
                        {product.colors.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {product.sizes.length > 0 ? (
                    <label className="flex items-center gap-2">
                      Size
                      <select
                        value={line.size ?? ''}
                        onChange={(e) => setLineVariant(line.key, line.color, e.target.value || undefined)}
                        aria-invalid={!line.size || undefined}
                        className="border bg-[var(--color-background)] px-2 py-1 text-sm text-[var(--color-foreground)]"
                        style={{ borderColor: line.size ? 'var(--color-border)' : 'var(--color-primary)' }}
                      >
                        {!line.size && <option value="">Choose…</option>}
                        {product.sizes.map((sz) => (
                          <option key={sz} value={sz}>
                            {sz}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <span>One size</span>
                  )}
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Decrease quantity of ${product.name}`}
                    onClick={() => setLineQuantity(line.key, line.qty - 1)}
                    className="grid size-9 place-items-center border border-[var(--color-border)]"
                  >
                    −
                  </button>
                  <span className="w-8 text-center font-mono">{line.qty}</span>
                  <button
                    type="button"
                    aria-label={`Increase quantity of ${product.name}`}
                    onClick={() => setLineQuantity(line.key, line.qty + 1)}
                    className="grid size-9 place-items-center border border-[var(--color-border)]"
                  >
                    +
                  </button>
                </div>
              </div>
              <button
                type="button"
                aria-label={`Remove ${product.name}${line.size ? ` size ${line.size}` : ''} from cart`}
                onClick={() => removeLine(line.key)}
                className="self-start text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)]"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <aside className="h-fit border border-[var(--color-border)] bg-[var(--color-card)] p-6">
          <p className="eyebrow">Order summary</p>
          <div className="mt-6 flex justify-between text-sm">
            <span>Subtotal</span>
            <span className="font-mono">{formatPrice(subtotal)}</span>
          </div>
          <div className="mt-3 flex justify-between text-sm text-[var(--color-muted-foreground)]">
            <span>Delivery</span>
            <span>Free</span>
          </div>
          <div className="mt-6 flex justify-between border-t border-[var(--color-border)] pt-5 font-bold">
            <span>Total</span>
            <span className="font-mono">{formatPrice(subtotal)}</span>
          </div>
          {missingSize && (
            <p className="mt-5 text-xs text-[var(--color-primary)]">Choose a size for every item before placing the order.</p>
          )}
          <button
            type="button"
            onClick={() => setPlaced(true)}
            disabled={missingSize}
            className="btn-primary mt-6 w-full disabled:opacity-50"
          >
            Place demo order
          </button>
          <p className="mt-2 text-center text-xs text-[var(--color-muted-foreground)]">Demo checkout — no payment is taken.</p>
          {tryable.length > 0 && (
            <Link to={wearUrl(tryable)} className="btn-secondary mt-3 w-full">
              Try on in fitting room
            </Link>
          )}
          <button type="button" onClick={clearCart} className="btn-secondary mt-3 w-full">
            Clear cart
          </button>
        </aside>
      </div>
    </div>
  )
}
