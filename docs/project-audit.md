# Project audit (historical Phase 1 baseline)

This file records the pre-Supabase baseline and is not a statement of the current implementation. Current status is maintained in `docs/progress.md` and the Phase 3 engine documents.

## Existing architecture

The BikErGang is a Next.js 16 App Router application using React 19, strict TypeScript, Tailwind CSS, and a compact client-side `StoreProvider`. Routes cover the storefront, product detail, wishlist, compare, cart, checkout, confirmation, account/orders, rider profile, garage, Moto AI presentation, research experiment, and admin catalog/compatibility/experiment views.

The v0 visual system is concentrated in `app/globals.css`, `components/site-shell.tsx`, shared UI components, and five local product/hero images. These routes, flows, branding, responsive patterns, and the premium dark visual language must be preserved.

## State and data

Cart, wishlist, comparison, checkout snapshot, garage, experiment mode, and profile-complete state are ephemeral React state. Catalog reads come from deterministic fixtures exported through `lib/store-data.ts`. Phase 1 expands this seam so the same fixtures can feed the storefront and database seed process.

## Strengths

- Broad, coherent customer and admin route coverage.
- Strict TypeScript and small reusable UI/state components.
- Clear The BikErGang, Moto AI, and MotoMatch AI naming.
- Functional client-side commerce journey suitable for incremental persistence.

## Technical debt and risks

- Client state is lost on refresh and is not authenticated or authorized.
- Admin routes have no server-enforced role boundary yet.
- Auth screens are presentational; Supabase Auth integration belongs to Phase 3.
- Recommendation, compatibility, review insight, Moto AI, analytics, and experiment outputs are presentation fixtures—not implemented engines or persisted evidence.
- Product detail currently falls back to the first product for an unknown slug; database-backed routing should use a real not-found boundary.
- Checkout creates a database order and a separate Paymob or Fawry attempt when that test provider is configured. Only verified provider events may imply confirmation; neither staging environment has been exercised yet.
- Generated review insights and match factors are presentation fixtures until their later deterministic pipelines exist.

## Replacement seams

`lib/store-data.ts`, `StoreProvider`, and fixture imports will progressively be replaced by feature/domain services, Server Actions, and Supabase queries. Security must remain server/database enforced; client-side admin visibility is never sufficient.
