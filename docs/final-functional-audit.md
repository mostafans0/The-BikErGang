# Final functional audit

Audit date: 2026-09-01. Scope: source inspection, live localhost browser checks, hosted Supabase integration/integrity suites, and production build. Data source is the linked project `wjjdenzndxbtfdzbddco` unless noted.

## Route inventory

| Surface | Route(s) | Access | Data and verified behavior |
|---|---|---|---|
| Home/catalog | `/`, `/shop`, `/shop?page=2` | Public | Supabase-persisted products, URL search/filter/sort/pagination, application inventory and authored EGP prices. Browser-verified with 318 products. |
| Product | `/product/[slug]` | Public | Variants, stock, approved reviews, persisted review themes, compatibility/size honest unavailable states. Invalid slug returns the custom 404. |
| Recommendations/compare | `/recommendations`, `/compare` | Public; personalized persistence when signed in | Deterministic ranking and comparison. Missing embeddings/provider degrade to keyword/deterministic behavior. |
| Auth | `/login`, `/register`, `/forgot-password`, `/reset-password`, `/auth/callback` | Public | Validated forms, safe `next` redirects, recovery/callback flow and understandable errors. |
| Rider/commerce | `/profile`, `/garage`, `/wishlist`, `/cart`, `/checkout`, `/account`, `/account/orders`, `/account/orders/[id]`, `/order-confirmation` | Customer owner | Anonymous browser requests redirect to login. Hosted suites verify profile/garage persistence, cart/wishlist ownership, stock validation, atomic checkout and immutable order snapshots. |
| Moto AI | `/ai`, `/api/moto-ai` | Authenticated, AI condition allowed during study | Strict validated tools, bounded history/rate, canonical persistence and deterministic fallback. Live provider verification is deferred because no key/embeddings exist. |
| Research | `/experiment` | Authenticated consented participant | Pseudonymous consent, balanced immutable condition, owned sessions, CONTROL isolation, verified selection and 1–5 questionnaire. |
| Admin | `/admin`, `/admin/products`, `/admin/products/new`, `/admin/products/[id]`, `/admin/compatibility`, `/admin/orders`, `/admin/experiments` | ADMIN only | Product/catalog/inventory/fitment/order management, analytics, study readiness, statistics and pseudonymous exports. Hosted tests deny customer mutation/escalation. |
| Events/exports | `/api/events`, `/api/events/search`, `/api/recommendation-events`, `/admin/experiments/export` | Validated same-origin or trusted session/admin | Canonical event validation, server-derived participant context, bounded metadata and private export. |

## Controls and states

- Search, category filter, price sort and Apply were exercised together; the URL and 14-result set updated and sorted correctly.
- Product variant selection exposes per-variant live stock; quantity, cart and wishlist actions are enabled only where meaningful.
- Important client mutations expose pending/disabled and inline error/success messages. Server authorization is repeated inside actions, not inferred from route visibility.
- Existing variants intentionally cannot be deleted because order-history integrity takes precedence; the disabled control explains this.
- Empty, missing-profile, missing-motorcycle, missing-chart, missing-analysis, zero-result, insufficient-sample, provider-unavailable and 404 states are explicit.
- Mobile 390×844, tablet 768×1024 and desktop 1440×900 shop checks had no horizontal overflow. Semantic landmarks, form labels, button names and keyboard-native controls are present. A full specialist WCAG audit remains recommended before public launch.

## Defects closed in Phase 5

The storefront mapper treated Supabase's one-to-one inventory relation as an array, making every product appear out of stock. It now maps the relation correctly; the live browser shows the real mix of stocked/out-of-stock variants. The final data validator now paginates beyond Supabase's default 1,000-row response and validates all 1,255 variants.

## Evidence

Passing suites: deterministic dataset validation; hosted full-data validation; 12 Vitest unit tests; intelligence and Phase 4 tests; hosted auth/commerce/admin; hosted intelligence/RLS; hosted Phase 5 cross-user, immutable-assignment, role-escalation and trusted-analytics tests. Type checking, lint and production build form the release gate.

Authenticated browser form submission was not used to avoid entering credentials through automation; equivalent end-to-end ownership and mutation paths are covered directly against hosted Supabase with isolated users and cleanup.
