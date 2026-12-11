# Security audit

Audit date: 2026-09-01. Result: no known release-blocking authorization defect in the tested scope.

## Trust boundaries

```mermaid
flowchart LR
  B[Browser and public anon key] --> N[Next validation boundary]
  N --> U[Cookie-authenticated Supabase client]
  U --> R[PostgreSQL RLS and constraints]
  N --> S[Trusted server services]
  S --> R
  A[ADMIN role verified server-side] --> S
  O[OpenAI server-only provider] --> N
```

- Service-role and OpenAI keys are server-only and absent from browser-prefixed variables. Identity/role/participant IDs are derived from verified sessions, never trusted from submitted user IDs.
- Every sensitive action verifies authentication/authorization at the mutation boundary. Admin layout visibility is defense in depth; actions independently require ADMIN.
- RLS separates public catalog reads from owner-only profiles, garage, commerce, recommendation history, experiment rows and AI conversations. Users cannot insert assistant/system/tool messages.
- Checkout is one database transaction with row locking, authoritative price/stock recalculation, non-negative inventory and immutable snapshots.
- Assignment and session condition are immutable and database-constrained. CONTROL cannot access AI, semantic retrieval or personalized recommendations through pages, services or APIs.
- Analytics/event inputs use an allowlist and bounded metadata; experiment association is server-derived. Admin exports are pseudonymous and omit email, name and profile identifiers.
- OpenAI input is bounded; tool schemas are strict; the model receives no arbitrary SQL or secret capability. Provider failures return safe messages/fallbacks.

## Verification

Hosted tests prove cross-user denial for profiles, carts, wishlists, orders, conversations and experiment sessions; immutable assignment/condition; customer role-escalation denial; untrusted analytics denial; admin mutation denial; and cleanup of temporary identities. Migration/schema lint and the 44-table RLS baseline are recorded in database documentation.

## Residual operational risks

- Configure exact production Supabase Auth site/redirect URLs and the Vercel origin; do not retain localhost in production.
- Rotate any credential ever pasted into a terminal/chat. Never use a service-role key as a Supabase CLI access token; CLI tokens use the `sbp_...` format.
- Add platform rate limiting/WAF for multi-instance production; the AI route's current in-process limiter is only a local defense.
- Define retention/deletion periods for events, searches, conversations and study data before recruitment. Monitor database/egress growth against the Free plan.
- Run dependency/security scanning and a specialist accessibility/privacy review as ongoing release operations.
