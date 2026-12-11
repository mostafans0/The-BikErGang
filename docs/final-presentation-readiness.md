# Final presentation readiness

Canonical public URL: `https://bikergang.vercel.app`

The site is deployed on Vercel (Hobby plan) with the Next.js proxy (middleware) running as a native Vercel function. Supabase Auth uses the same canonical URL, while localhost redirects remain available only for development. The prior Netlify deployment (`thebikergang.netlify.app`) remains as an unreferenced fallback.

| Surface | Interactive | Polished | Ready |
|---|---:|---:|---:|
| Home | Yes | Yes | Yes |
| Shop | Yes | Yes | Yes |
| Search | Yes | Yes | Yes |
| Product | Yes | Yes | Yes |
| Recommendations | Yes | Yes | Yes |
| Compare | Yes | Yes | Yes |
| Compatibility | Yes | Yes | Yes |
| Sizing | Yes | Yes | Yes |
| Garage | Yes | Yes | Yes |
| Wishlist | Yes | Yes | Yes |
| Cart | Yes | Yes | Yes |
| Checkout | Yes | Yes | Yes |
| Payment | Yes | Yes | Yes |
| Orders | Yes | Yes | Yes |
| Account | Yes | Yes | Yes |
| Notifications | Yes | Yes | Yes |
| Moto AI | Yes, or graceful unavailable state | Yes | Yes |
| Admin | Yes | Yes | Yes |
| Analytics | Yes | Yes | Yes |

The primary customer and administrator walkthroughs have no intentionally exposed dead end. External payment, carrier, email, ERP, and WMS capabilities are replaced only where the application owns the displayed state and never by false third-party claims.

Production configuration preserves TOTP MFA, email confirmation, RLS, server-only service-role access, and the Paymob/Fawry presentation scenarios. Paid Supabase vector buckets are disabled; the PostgreSQL semantic-search architecture remains intact.
