# Consolidated Code Review — The BikErGang / MotoMatch AI

**Date:** 2026-11-17
**Reviewed artifact:** source downloaded from the Vercel production deployment (`dpl_3WZCtLTW…`, deployed 2026‑09‑06), flattened to `Desktop/bikergang` (609 source files).
**Method:** five parallel domain reviewers (architecture/TS, security/RLS/auth, payments, intelligence, experiment/stats) reading the code directly. No build/install was run.

## Verdict

This is **strong, thesis‑grade engineering** — notably more disciplined than typical for a student project. Security and payments are enforced at the **database layer** (RLS + `SECURITY DEFINER` RPCs), the intelligence layer genuinely upholds ADR‑004 (deterministic recommendations; the LLM never selects products), and the experiment layer upholds ADR‑006 (correct Welch t‑test, honest empty states, no fabricated results).

**No Critical findings. No security/payments Critical or High.** The two High items are performance/scalability, not correctness or safety. Everything else is hardening or methodology polish.

| Dimension | Posture | Critical | High | Medium | Low |
|---|---|---|---|---|---|
| Architecture / TypeScript | Strong, clean modular monolith | 0 | 2 | 4 | 3 |
| Security / RLS / auth / AI safety | Excellent (DB‑enforced) | 0 | 0 | 2 | 2 |
| Payments (Paymob/Fawry) | Forge‑proof, correct | 0 | 0 | 2 | 3 |
| Intelligence (ADR‑004) | Upheld; math sound | 0 | 0 | 1 | 3 |
| Experiment / stats (ADR‑006) | Sound & honest | 0 | 0 | 2 | 4 |

---

## High

1. **`getViewer()` not memoized — duplicate auth+DB queries per request.** `lib/auth.ts:7`. Called 84× across 28 files; each runs `auth.getUser()` + a `profiles`/`roles` join. A single render fires the same query many times. **Fix:** wrap `getViewer` (and `createSupabaseServerClient`) in React `cache()`.
2. **`listProducts` fetches the whole catalog, then filters/sorts/paginates in JS.** `features/products/service.ts:46`. Every catalog page, search, AI tool call, and recommendation run pulls the entire `products` table. **Fix:** push filter/order/pagination into Postgres (`.ilike/.eq/.range`) or a `search_products` RPC / tsvector.

## Medium

3. **Unauthenticated analytics endpoints (DoS / pollution).** `app/api/events/route.ts:6`, `app/api/events/search/route.ts:6`. POST writes to `user_events`/`search_events` via service‑role, no auth or rate‑limit, unbounded `jsonb` metadata. Cross‑user integrity is safe (`profile_id` set server‑side), but anyone can flood/bloat the tables. **Fix:** require a session, reuse the `moto-ai` rate‑limit, cap metadata size.
4. **Presentation‑mode can mark a payment PAID without provider verification.** `supabase/migrations/202609030021_presentation_payments_and_delivery.sql:5` (`apply_presentation_payment_status`). `service_role`‑only and env‑gated (`PRESENTATION_MODE`, `ALLOW_PRESENTATION_MODE_IN_PRODUCTION`), but if those flags are ever enabled in prod a real order is marked paid with no money moving. **Fix:** assert non‑production at runtime; keep the flags hard‑off in prod.
5. **Stale‑payment expiry never releases reserved inventory.** `supabase/migrations/202609040001_expire_stale_payments.sql` + `…_202609030020_unpaid_order_cancellation.sql`. Expiring a stale payment sets `payment_status='expired'` but only the admin‑only cancel RPC restocks. Abandoned checkouts hold stock indefinitely → stock‑starvation (not oversell). **Fix:** restock inventory when expiring, same as the cancel RPC.
6. **Cron sweep fails open if `CRON_SECRET` is unset.** `app/api/cron/payments-sweep/route.ts:6`. Expected header collapses to `"Bearer "`, which anyone can send. Impact bounded (idempotent expiry/reconcile, no data disclosure). **Fix:** return 401/500 when `CRON_SECRET` is empty.
7. **Recommendation‑event map under‑counts `compared`/`wishlisted` (biases the AI arm).** `features/recommendations/service.ts:46`. Inline map omits `compared` and mis‑keys `wishlist` vs `wishlisted`, so those events (AI‑condition only) never fan into `user_events`/`experiment_events`. The canonical `recommendationEventMap` (`features/analytics/events.ts:9`) exists but is unused here. **Fix:** use `recommendationEventMap`. *(Directly affects experiment interaction counts — worth fixing before any real study run.)*
8. **Temporal confound in condition assignment.** `features/experiments/assignment.ts` + `features/experiments/policy.ts:9`. AI can only be assigned after `aiReady` (OpenAI + embeddings + Phase‑3 verified), so CONTROL skews to the early cohort and AI to the later — condition confounded with recruitment time. **Fix:** open both arms concurrently (gate the whole study on readiness) or document as an explicit limitation.
9. **AI chat product chips are partly model‑curated.** `features/ai/orchestrator.ts:34`. Chips are the union of all products the model inspected via any tool (first 8, tool‑call order), carrying no rank/score — so the model influences which products surface, mixed with ranked results. All IDs are real/tool‑sourced (no ADR‑004 violation), but "which products" is partly model‑driven. **Fix:** tag references by source tool and preserve deterministic rank, or restrict chips to the ranked run.
10. **Money representation split: float EGP vs integer minor units.** `features/products/service.ts:28,37`. Catalog/recommendation domain uses `price_minor/100` (float), while commerce/payments correctly keep integer minor units; `formatCurrency` with `maximumFractionDigits:0` can silently drop piastres. **Fix:** keep `priceMinor` in the `Product` type; convert only at the formatting boundary.
11. **Unsafe `as unknown as` casts discard generated Supabase types.** `features/products/service.ts:40,42`, `features/recommendations/service.ts:35`. If a `select(...)` drifts from the hand‑written `RawProduct` shape the compiler won't catch it. **Fix:** type select results via the generated `Database` types.
12. **Dead `searchProducts` duplicate drifts from real search.** `lib/catalog.ts:15`. Duplicates `listProducts` semantics but is used only by `scripts/validate-data.ts`, so the validator no longer tests production search. **Fix:** delete it and have the script exercise `listProducts`, or share one matcher.
13. **Pervasive single‑line, multi‑statement formatting.** Whole codebase (e.g. `features/products/service.ts:46`). 200+‑char lines packing 10+ statements hurt review/diff/debugging and obscure the scoring/filter logic. **Fix:** run Prettier with a sane print width across `features/` and `lib/`.

## Low

- **Paymob lookup key not in signed HMAC fields** (`features/payments/providers/paymob.ts:10,28`) — defense‑in‑depth; also match on signed `order.id`.
- **Paymob `amount_cents`/`currency` not finite‑guarded before the RPC** (`providers/paymob.ts:31`) — add explicit guard.
- **Reconcile sweep covers Fawry only, not Paymob** (`features/payments/service.ts:104`) — operational gap.
- **AI `addToCart`/`addToWishlist` tools could be nudged by injected tool content** (`features/ai/tools.ts:39`) — blast radius is the user's own cart/wishlist (viewer‑scoped RLS, no checkout tool); consider a user‑turn confirmation flag.
- **Assignment is deterministic balancing, not randomized** (`features/experiments/assignment.ts`) — describe accurately in the thesis.
- **CI95 t‑multiplier bucketed by wrong df** (`features/experiments/analysis/statistics.ts:7`) — descriptive CIs slightly too narrow; p‑value unaffected. Index by `df = n−1`.
- **`assigned_condition` not trigger‑protected** (`202608300017_phase4_research_integrity.sql:45`) — defense‑in‑depth; add immutability trigger.
- **Possible double‑count of selection events** (`features/experiments/service.ts:37`) — de‑dup `product_selected`.
- **Budget concept duplication** (`features/recommendations/engine.ts:8` vs `scoring.ts:9`) — document request‑max vs preference‑budget.
- **Keyword‑fallback flat 0.5 semantic score not recorded on `recommendation_runs`** (`features/search/semantic-service.ts:11`) — persist the `fallback` flag so analysis can segment.
- **`createSupabasePublicClient` aliased as `…ServerClient`** (`features/products/service.ts:3`) — misleading; catalog reads run anonymous. Use the real name.
- **Wishlist N+1** (`features/commerce/service.ts:38`) — use the batched `getProductsByIds`.
- **`tsconfig` `target: ES6` + lint lacks strict TS rules** (`tsconfig.json:5`) — raise to ES2022, add `@typescript-eslint` type‑checked rules.

---

## Cross‑cutting observation — doc/state drift

The deployed code's docs (`README.md`, `docs/progress.md`) claim **"zero embeddings"** and **"experiment stays CONTROL‑only until `PHASE3_LIVE_AI_VERIFIED=true`."** But the **live `Biker` database now has 318 product embeddings, 5 AI conversations, and 60 AI messages** — so the running system has advanced past the Sep‑6 snapshot's documentation (OpenAI + embeddings were configured and run later). The experiment itself is still CONTROL‑only (0 results), consistent with the docs. For thesis accuracy, reconcile the docs with the live state before writing it up.

## Strengths (worth stating in the thesis)

- **Database‑enforced authorization.** All 45 tables RLS‑enabled; privileged transitions only via `SECURITY DEFINER` RPCs; three‑layer admin checks over a single `is_admin()` source of truth. Even a compromised Server Action can't bypass it.
- **Forge‑proof payments.** Both providers verify HMAC with `timingSafeEqual` before any state change; one idempotent, forward‑only RPC re‑checks amount+currency (EGP) and dedups replays; checkout is transactional and oversell‑safe.
- **Honest, reproducible intelligence & study.** Deterministic hybrid ranking with persisted per‑signal scores and real reasons; correct Welch–Satterthwaite t‑test with an exact p‑value; honest empty states; no fabricated metrics.

## Suggested fix order

1. **Before any real study run:** #7 (event map bias) and #8 (temporal confound) — they affect data validity.
2. **Before/at production:** #4 (presentation‑mode flags off), #3 (analytics auth/rate‑limit), #6 (cron fail‑closed), #5 (inventory release).
3. **Scalability:** #1 (`cache()`), #2 (DB‑side catalog query).
4. **Code‑health sweep:** #10–#13 and the Low items.
