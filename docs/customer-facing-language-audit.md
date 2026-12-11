# Customer-facing language audit

Audit date: 2026-09-02. Scope: storefront pages, customer account and commerce pages, shared components, customer-visible action/API responses, metadata, and administrator commerce views. Research consent, participant tasks, researcher dashboards, tests, migrations, seed utilities, and internal documentation are classified separately and are not treated as ordinary storefront copy.

## Findings and disposition

| File | Original wording | Customer-visible? | Replacement | Reason |
|---|---|---:|---|---|
| `components/checkout-form.tsx` | “Payment is an internal thesis simulation.” | Yes | “Payment status will remain pending until payment is confirmed.” | Accurately describes status without development framing. |
| `components/checkout-form.tsx` | “Place simulated order” | Yes | “Place Order” | The action creates a real database order but does not collect payment. |
| `app/checkout/page.tsx` | “Secure internal checkout” | Yes | “Checkout” | Removes implementation language and avoids an unsupported security claim. |
| `app/checkout/page.tsx` | “The server will revalidate live prices and inventory…” | Yes | “Prices and availability are confirmed…” | Expresses the customer outcome instead of implementation details. |
| `app/order-confirmation/page.tsx` | “Your simulated order…” | Yes | “Your order has been placed successfully…” | The order is genuinely persisted. |
| `app/order-confirmation/page.tsx` | “No external payment was charged.” | Yes | “Payment status: Pending” | Uses the actual order state. |
| `app/account/orders/page.tsx` | “Completed internal checkout orders…” | Yes | “Orders you place…” | Removes implementation framing. |
| `app/account/orders/[id]/page.tsx` | Raw `simulated_paid` status display | Yes | Separate Order status and Payment status; legacy value maps to Pending | Prevents an inaccurate payment claim during migration. |
| `components/product-detail.tsx` | “Representative catalog image for this fictionalized product configuration…” | Yes | Removed | Provenance belongs in internal catalog records because the catalog products are themselves fictional. |
| `components/product-detail.tsx` | “approved reviews” | Yes | “reviews” | Moderation/storage state is not useful customer copy. |
| `components/product-detail.tsx` | “Deterministic size match” | Yes | “Size guidance” | Removes implementation mechanics. |
| `components/product-detail.tsx` | Raw compatibility specificity such as `none` | Yes | Removed | Internal matching evidence is not customer language. |
| `components/product-detail.tsx` | “Quantities are checked against live inventory.” | Yes | “Availability is confirmed when you place your order.” | Does not imply an ERP/WMS integration. |
| `components/product-detail.tsx` | “Verified” on generated review fixtures | Yes | Removed | Prevents false verified-purchase marketing. |
| `components/review-intelligence.tsx` | “persisted analyses · deterministic, versioned processing” | Yes | “Insights from … reviews” | Focuses on the customer benefit. |
| `components/review-intelligence.tsx` | Deterministic/generative methodology note | Yes | “Review insights summarize the feedback shown on this page.” | Keeps implementation details internal. |
| `app/page.tsx` | “Browse a real catalog…” | Yes | “Browse motorcycle gear…” | Does not imply merchant-origin inventory. |
| `app/page.tsx` | “Database catalog · Live Supabase products” | Yes | “Product catalog · Current product range” | Removes vendor and unsupported live-merchant wording. |
| `app/page.tsx` | “Persistent motorcycles” | Yes | “Saved motorcycles” | Customer-focused wording. |
| `app/page.tsx` | “Server-validated stock” | Yes | “Availability confirmed at checkout” | Describes the observable behavior. |
| `app/page.tsx` | “Deterministic recommendations. Grounded AI help.” and semantic reranking mechanics | Yes | “Recommendations shaped around your ride.” | Removes architecture terminology. |
| `app/ai/page.tsx` | “Store facts and actions come from … Supabase.” | Yes | Product-suggestion and guidance description | Removes database-vendor details. |
| `app/ai/page.tsx` | Chat shown even when the provider key is absent | Yes | Neutral “Moto AI is currently unavailable” state | Does not present unavailable AI as live. |
| `features/ai/orchestrator.ts` | “because OpenAI is not configured” | Yes, via API/chat | Neutral unavailable message | Configuration stays server-side. |
| `components/moto-ai-chat.tsx` | “Ask about real gear” / “checking live store data” | Yes | “Ask Moto AI” / “checking the catalog” | Avoids unsupported sourcing claims. |
| `features/search/semantic-engine.ts` | OpenAI configuration and semantic-index explanations | Potentially | Neutral smart-search fallback | Silently preserves standard search without exposing dependencies. |
| `features/search/semantic-service.ts` | “query embedding could not be generated” | Potentially | Neutral smart-search fallback | Removes technical failure details. |
| `app/shop/page.tsx` | “Database catalog” | Yes | “Shop motorcycle gear” | Customer-focused heading. |
| `app/shop/page.tsx` | Semantic/reranking mechanics | Yes | Concise result explanation | Removes implementation mechanics. |
| `app/recommendations/page.tsx` | “deterministic, versioned score” | Yes | Rider Match benefit language | Recommendation logic is operational; architecture wording is unnecessary. |
| `app/recommendations/page.tsx` | “public signals” / “recommendation run is stored” | Yes | Profile and activity explanation | Removes storage mechanics. |
| `app/admin/page.tsx` | “Revenue” and “Revenue ÷ orders” | Admin | “Gross order value” and “Gross value ÷ orders” | Orders are not externally payment-settled. |
| `app/admin/page.tsx` | “Canonical server-persisted taxonomy” | Admin | “customer events” | Removes engineering terminology. |
| `app/admin/page.tsx` | Recommendation runs “generated” | Admin | “created” | Professional operations wording. |
| `app/actions/rider.ts` | “Rider profile saved to Supabase.” | Yes | “Rider profile saved.” | Removes vendor details. |
| `app/layout.tsx` | Product-style title missing category context | Yes, metadata | “The BikErGang — Motorcycle Gear & Accessories” | Clear customer-facing brand metadata. |

## Legitimate internal and research terminology

- `app/experiment/**`, `app/admin/experiments/**`, and `features/experiments/**` retain study, condition, participant, consent, and statistical language because these are intentional research surfaces.
- Tests retain mock, fixture, test, and temporary terminology.
- Seed and image provenance files retain generated, representative, and fictional terminology.
- Migrations retain historical schema values as an immutable audit trail; migration 018 replaces their active behavior.
- Source identifiers such as `recommendation_generated` remain internal analytics taxonomy and are explicitly allowlisted.

## Automated guard

`pnpm audit:customer-language` parses TypeScript/TSX string and JSX content under `app`, `components`, and `features`. It fails on prohibited presentation terms, with explicit allowlists for research-only routes and internal analytics identifiers. Final result: **passed with zero customer-facing findings**.
