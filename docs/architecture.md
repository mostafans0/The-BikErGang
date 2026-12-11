# Architecture

The application is a modular monolith: Next.js is the UI and application boundary, feature/domain services centralize reads and business operations, and Supabase Auth/PostgreSQL owns identity, durable state, constraints, and row-level authorization.

```mermaid
flowchart LR
  UI["Client Components\ninteraction only"] --> ACTIONS["Server Actions\nvalidated mutations"]
  UI --> ROUTES["Route Handlers\nintegrations and APIs"]
  RSC["Server Components\ndefault reads"] --> SERVICES["Feature/domain services"]
  ACTIONS --> SERVICES
  ROUTES --> SERVICES
  SERVICES --> SSR["Authenticated Supabase server client"]
  SSR --> RLS["PostgreSQL + RLS"]
  AUTH["Supabase Auth\ncookie session"] --> SSR
  ADMIN["ADMIN session\nserver role check + RLS"] --> ACTIONS
```

## Domain flow

```mermaid
flowchart TD
  AUTH["Supabase Auth"] --> PROFILE["Identity + rider profile"]
  PROFILE --> GARAGE["Motorcycle garage"]
  CATALOG["Catalog + variants + inventory"] --> MATCH["Compatibility + sizing"]
  GARAGE --> MATCH
  PROFILE --> MATCH
  MATCH --> RECOMMEND["Deterministic recommendation runs"]
  CATALOG --> RECOMMEND
  RECOMMEND --> COMMERCE["Cart, wishlist, order snapshots"]
  PROFILE --> RESEARCH["Experiment participation"]
  RECOMMEND --> RESEARCH
  CATALOG --> SEARCH["pgvector semantic retrieval"]
  AI["Moto AI provider boundary"] --> RECOMMEND
  AI --> SEARCH
```

Client code may use the public Supabase key and can access only rows allowed by RLS. Secrets, service-role access, analytics ingestion, recommendation writes, experiment administration, and assistant/system AI messages remain server-side. Route visibility is never treated as authorization.

Phase 2 reads flow from Server Components through `features/products`, `features/commerce`, `features/rider`, `features/garage`, and `features/admin`. Mutations flow through Zod-validated Server Actions; user ownership comes from the authenticated cookie session, never a submitted user ID. The Next.js proxy refreshes Supabase sessions and redirects unauthenticated protected routes, while admin layouts/actions independently verify the database role. Checkout is a PostgreSQL RPC so cart locking, stock validation, money recalculation, order snapshots, inventory changes, and cart conversion are atomic.

Public catalog queries are paginated and return detailed relations only for the current page. Product media continues to use local/public paths with fallbacks, avoiding database and Storage pressure during this phase.

Compatibility, sizing, and recommendation engines are deterministic domain services backed by the schema. Moto AI gathers intent, invokes 18 narrow server tools, and explains structured results, but it cannot bypass those engines or independently invent store facts. Semantic retrieval uses the same product service after the filtered pgvector RPC and falls back to keyword search.

OpenAI is a server-only orchestrator and embedding provider, never the store database. Recent conversation messages and structured product references are bounded before requests. Tool mutations reuse commerce functions, while assistant/tool transcript rows and recommendation persistence use trusted server writes after session authorization.

## Supabase resource envelope

The deployment targets the current Supabase Free plan. Design and implementation must remain within 500 MB database storage, shared CPU/500 MB RAM, 5 GB egress plus 5 GB cached egress, and 1 GB file storage. Query paths should be indexed and paginated; event, conversation, experiment, and embedding growth must be measured and bounded; large product media should not be stored in PostgreSQL. Capacity must be checked before enabling high-volume telemetry, embedding generation, or media uploads.
