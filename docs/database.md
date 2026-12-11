# Database design

Phase 2 completes the normalized PostgreSQL domain model. The linked Supabase project has 44 public tables and RLS is enabled on all 44. Migrations are the source of truth; application tables must not be created manually in the dashboard.

## Domain map

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : owns
  ROLES ||--o{ PROFILES : assigns
  PROFILES ||--|| RIDER_PROFILES : describes
  PROFILES ||--|| RIDER_PREFERENCES : configures
  PROFILES ||--o{ USER_MEASUREMENTS : records
  PROFILES ||--o{ USER_MOTORCYCLES : garages
  MOTORCYCLE_MANUFACTURERS ||--o{ MOTORCYCLE_MODELS : makes
  MOTORCYCLE_MODELS ||--o{ MOTORCYCLES : has
  MOTORCYCLES ||--o{ USER_MOTORCYCLES : selected_as
  BRANDS ||--o{ PRODUCTS : supplies
  CATEGORIES ||--o{ PRODUCTS : classifies
  PRODUCTS ||--o{ PRODUCT_VARIANTS : offers
  PRODUCT_VARIANTS ||--|| INVENTORY : stocks
  PRODUCTS ||--o{ COMPATIBILITY_RULES : constrained_by
  MOTORCYCLES ||--o{ COMPATIBILITY_RULES : matches
  PROFILES ||--o{ CARTS : owns
  CARTS ||--o{ CART_ITEMS : contains
  PROFILES ||--o{ ORDERS : places
  ORDERS ||--o{ ORDER_ITEMS : snapshots
  PRODUCTS ||--o{ REVIEWS : receives
  PROFILES ||--o{ RECOMMENDATION_RUNS : requests
  RECOMMENDATION_RUNS ||--o{ RECOMMENDATION_RESULTS : ranks
  EXPERIMENT_PARTICIPANTS ||--o{ EXPERIMENT_SESSIONS : completes
  AI_CONVERSATIONS ||--o{ AI_MESSAGES : contains
```

## Tables by domain

| Domain | Tables |
|---|---|
| Identity | `roles`, `profiles` |
| Rider | `rider_profiles`, `rider_preferences`, `rider_category_budgets`, `rider_preferred_brands`, `user_measurements` |
| Motorcycle | `motorcycle_manufacturers`, `motorcycle_models`, `motorcycles`, `user_motorcycles` |
| Catalog | `brands`, `categories`, `products`, `product_variants`, `inventory`, `product_images`, `product_specs`, `tags`, `product_tags`, `product_size_charts`, `product_size_chart_entries` |
| Compatibility | `compatibility_rules` |
| Commerce | `carts`, `cart_items`, `wishlists`, `wishlist_items`, `orders`, `order_items` |
| Reviews | `reviews`, `review_analysis` |
| Recommendations | `recommendation_runs`, `recommendation_results`, `recommendation_events` |
| Search | `product_embeddings`, `search_events` |
| Research | `experiment_participants`, `experiment_tasks`, `experiment_sessions`, `experiment_events`, `experiment_results` |
| Analytics | `user_events` |
| AI | `ai_conversations`, `ai_messages` |

## Integrity rules

- UUID primary and foreign keys are used throughout. Slugs, SKUs, external identifiers, join pairs, review authorship, and recommendation ranks have database uniqueness constraints where required.
- Inventory, quantities, monetary amounts, years, measurements, priority values, ratings, score ranges, and timestamp orderings have checks. Inventory cannot be negative and cart quantities must be positive.
- Only one active cart, default wishlist, or primary motorcycle may exist per profile through partial unique indexes.
- Orders and order items preserve product name, SKU, quantity, unit price, currency, and totals as snapshots. Catalog deletion cannot rewrite order history.
- `updated_at` is maintained by a shared trigger. Profile role escalation and review moderation fields are protected by security-invoker triggers.
- Cascades are limited to true ownership or join-table lifecycles. Historical and reference relationships use `restrict` or `set null` semantics.

## Money and scoring

All money is stored as `bigint` integer minor units: one EGP is 100 piastres. Currency is explicitly constrained to `EGP`; PostgreSQL `money` and floating-point monetary storage are not used. Recommendation component and final scores use one normalized `0..1` scale.

## RLS ownership matrix

| Data class | Read | Write |
|---|---|---|
| Public catalog, compatibility, approved reviews, active experiment tasks | Anonymous and authenticated users | Admin only |
| Profile, rider settings, measurements, garage, carts, wishlists | Owning authenticated profile | Owner; admin only where explicitly required |
| Orders | Owning customer | Server/admin workflow only |
| Recommendation history and experiment participation | Owning participant | Server/admin workflow only |
| Product embeddings, analytics, search telemetry | Admin/server | Server only |
| AI conversations | Owning user only | Owning user for conversations and user-role messages; server for assistant/system/tool messages |

`is_admin()` derives authority from the authenticated profile role with a fixed search path. The service-role key remains server-only. AI system/tool messages are not exposed by ordinary user policies, and admins do not receive blanket access to private AI conversations.

## Seed and verification

`scripts/seed.ts` generates one deterministic, transactional, idempotent SQL seed. It includes catalog data plus motorcycle references, product metadata/tags, size charts, compatibility rules, approved review fixtures, and an empty-outcome experiment task definition. Research participants, sessions, results, and statistical outcomes are never fabricated.

```bash
pnpm seed -- --sql-file=supabase/.temp/phase2-seed.sql
pnpm supabase db query --linked --file supabase/.temp/phase2-seed.sql
pnpm supabase db query --linked --file supabase/tests/phase2_remote_verification.sql
pnpm supabase db query --linked --file supabase/tests/phase2_constraints_and_rls.sql
```

Verified hosted totals after a repeat seed run: 25 brands, 8 categories, 318 products, 1,255 variants/inventory rows, 23,328 inventory units, 318 images, 954 specs, 63 tags, 1,539 product-tag links, 2 size charts/12 entries, 12 manufacturers, 32 models, 96 motorcycles, 96 compatibility rules, 636 approved review fixtures, and 1 experiment task.

## Application commerce migrations

- `202608160014_commerce_application_functions.sql` gives every variant a unique SKU, supports optional variant-level pricing, adds the atomic one-primary-motorcycle operation, and adds transactional active-cart checkout with stock locking and immutable order snapshots.
- `202608160015_public_rls_policy_refinement.sql` separates anonymous public-catalog predicates from ADMIN policies so public reads never depend on calling a privileged role helper.

Commerce and payment migrations through `020` are applied to project `wjjdenzndxbtfdzbddco`. Migration `018` records orders as payment-pending; migration `019` adds payment attempts, idempotent webhook events, ownership policies, and the atomic verified-event function used by Paymob and Fawry adapters. Migration `020` adds idempotent unpaid-order cancellation and inventory release.

## Generated TypeScript

`types/database.ts` is generated from the linked schema and must be regenerated after schema changes:

```bash
pnpm supabase gen types typescript --linked > types/database.ts
```

Migration `202608190016_intelligence_vector_search.sql` changes `product_embeddings.embedding` to `vector(1536)`, aligns uniqueness with `(product_id, embedding_model)`, and adds the security-invoker `match_product_embeddings` cosine-similarity RPC. The selected `text-embedding-3-small` model produces 1,536 dimensions. The 318-product corpus uses an exact scan: this is simple and accurate at thesis scale and avoids consuming the Supabase Free plan's shared 500 MB RAM with an unnecessary ANN index.

Embedding rows store model, content hash, content version, and timestamps. Generation is explicit, batched, retry-bounded, and skips unchanged content. Recommendation runs/results/events and AI conversations/messages are bounded application evidence; retention and size must be monitored before high-volume deployment.
