import { Link } from 'react-router-dom'
import type { Product } from '@/data/catalog'
import { formatPrice } from '@/lib/money'
import { useStore } from '@/store'
import { useToast } from '@/components/Toast'
import { describeAdd } from '@/features/shop/cart'

export function ProductCard({ product }: { product: Product }) {
  const { addToCart, toggleWishlist, isWishlisted } = useStore()
  const notify = useToast()
  const saved = isWishlisted(product.slug)
  // Quick add from a listing: the default (first) colour; the size is picked in
  // the cart or on the product page, since the card has no size picker. (A
  // signed-in rider's cart is saved on the server, which needs a real size, so
  // for them a sized product is refused here and the toast links to the page.)
  const quickAdd = () => {
    const r = addToCart({ slug: product.slug, color: product.colors[0], addedFrom: 'shop' })
    notify({
      tone: r.status === 'invalid' ? 'error' : 'success',
      message: describeAdd(r, product.name),
      action: r.status === 'invalid' ? { label: 'Choose a size', to: `/product/${product.slug}` } : { label: 'View cart', to: '/cart' },
    })
  }
  return (
    <article className="group flex flex-col border border-[var(--color-border)] bg-[var(--color-card)]">
      <div className="relative aspect-square overflow-hidden bg-[var(--color-secondary)]">
        <Link to={`/product/${product.slug}`} aria-label={product.name}>
          <img
            src={product.image}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        </Link>
        <button
          type="button"
          onClick={() => toggleWishlist(product.slug)}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
          className="absolute right-3 top-3 grid size-9 place-items-center bg-[var(--color-background)]/85 text-lg"
          style={{ color: saved ? 'var(--color-primary)' : 'var(--color-foreground)' }}
        >
          {saved ? '♥' : '♡'}
        </button>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-widest text-[var(--color-muted-foreground)]">{product.category}</p>
            <Link
              to={`/product/${product.slug}`}
              className="mt-1 block font-heading text-lg font-bold hover:text-[var(--color-primary)]"
            >
              {product.name}
            </Link>
          </div>
          <span className="shrink-0 font-mono text-sm">{formatPrice(product.price)}</span>
        </div>
        <p className="line-clamp-2 text-sm leading-6 text-[var(--color-muted-foreground)]">
          {product.shortDescription || product.description}
        </p>
        <div className="mt-auto flex items-center justify-between border-t border-[var(--color-border)] pt-4">
          <span className="text-xs text-[var(--color-muted-foreground)]">★ {product.rating.toFixed(1)}</span>
          <button
            type="button"
            onClick={quickAdd}
            className="btn-primary h-9 px-4"
            aria-label={`Add ${product.name} to cart`}
          >
            Add
          </button>
        </div>
      </div>
    </article>
  )
}
