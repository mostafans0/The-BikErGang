# Architectural decisions

## ADR-001 — Modular Monolith
Next.js remains the application and backend boundary. Microservices are not justified for the thesis scope.

## ADR-002 — Supabase/PostgreSQL
PostgreSQL is the primary durable database; Supabase supplies Auth, database access, and RLS.

## ADR-003 — pgvector
Future semantic retrieval will use the PostgreSQL `vector` extension. Pinecone is not introduced.

## ADR-004 — Deterministic Recommendation Engine
Deterministic domain logic will select and score products. LLMs may explain or gather input but must not independently choose the recommendation set.

## ADR-005 — AI Provider Abstraction
Future provider code belongs behind `lib/ai/provider.ts`; unrelated business modules will not contain scattered OpenAI SDK calls.

## ADR-006 — Experiment Integrity
Participant results and statistical outcomes are never fabricated. Empty states remain empty until real persisted sessions exist.

## ADR-007 — Provider-confirmed payment
Checkout creates the order before starting a Paymob test or Fawry staging attempt. No click or browser return marks payment as paid; only an authenticated provider event may do so. Attempts remain immutable history for retries.

## ADR-008 — Money Storage
PostgreSQL `money` is not used. Monetary values use integer minor units (`bigint`) and explicit currency codes; UI fixture values remain numeric major-unit EGP amounts and are converted at persistence boundaries.

## ADR-009 — EGP Currency
EGP is the only commerce currency for the current thesis application. Presentation uses the shared `lib/money.ts` formatter.

## ADR-010 — Normalized Recommendation Scores
Recommendation component and final scores use a `0..1` numeric scale. Ranks are positive and unique inside each run, and the same product cannot appear twice in one run.

## ADR-011 — Defer Vector Dimension and ANN Index
Phase 2 stores embeddings in an unconstrained pgvector `vector` column. Dimension, distance operator, and ANN index depend on the Phase 11 embedding model and measured corpus; fixing them earlier would encode an unsupported guess.

## ADR-012 — Preserve Historical Snapshots
Orders persist catalog-facing names, SKU, quantity, unit price, currency, and totals. Later catalog edits or deletion must not alter historical commerce evidence.

## ADR-013 — Private AI Transcript Boundary
AI conversations are visible only to their owning user. User-role messages may be inserted by the owner; assistant, system, and tool messages require a trusted server path. System/tool content is never exposed through ordinary user policies.

## ADR-014 — Forward-Only Security Repair
Applied migrations are immutable. The trigger privilege-context issue discovered by the transactional RLS suite was repaired in migration 013 with security-invoker trigger functions, preserving an auditable migration history.

## ADR-015 — Supabase Free Plan Resource Budget
The project must remain compatible with the owner's current Supabase Free plan: 500 MB database storage, shared CPU with 500 MB RAM, 5 GB egress, 5 GB cached egress, 1 GB file storage, and 50,000 monthly active users. Future phases must prefer compact normalized rows, bounded event retention, pagination, selective indexes, cached/public assets, and batched server operations. Analytics, AI transcripts, experiment events, embeddings, and uploaded media require explicit growth monitoring and retention policies before production use. Unlimited API requests do not remove CPU, memory, database, storage, or bandwidth constraints.

## ADR-016 — Cost-efficient 1,536-dimensional embeddings
Product and query embeddings use configurable `text-embedding-3-small` by default. Its 1,536-dimensional output is sufficient for the 318-item English catalog. Content hashes prevent routine regeneration, and exact cosine retrieval is preferred over an ANN index until measured corpus or latency evidence justifies the memory cost.

## ADR-017 — Responses API with grounded tools
Moto AI uses the OpenAI Responses API through one server-only provider. The default chat model is configurable (`gpt-5.6-luna`). The model interprets requests and chooses strict functions, while PostgreSQL and deterministic engines remain authoritative for products, money, stock, compatibility, sizing, recommendations, and mutations.

## ADR-018 — Explicit CONTROL and AI search paths
Keyword search remains the CONTROL path. AI search is an explicit request parameter that invokes semantic retrieval and deterministic reranking. No semantic call occurs during ordinary catalog/product rendering, and the removed preview toggle cannot silently execute or display fixture intelligence.
