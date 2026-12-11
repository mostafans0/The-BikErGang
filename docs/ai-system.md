# MotoMatch AI system

```mermaid
flowchart TD
  U[Authenticated user] --> O[Moto AI orchestrator]
  O --> R[OpenAI Responses API]
  R --> T[Strict function calls]
  T --> D[Shared domain services]
  D --> DB[Supabase PostgreSQL and RLS]
  DB --> T
  T --> R
  R --> O
  O --> UI[Grounded text, product references, actions]
```

`lib/ai/provider.ts` defines the practical text/tool and embedding boundary; `openai-provider.ts` is the server-only implementation. Defaults are `gpt-5.6-luna` for chat and `text-embedding-3-small` at 1,536 dimensions. Model names are configurable and the API key exists only in `.env.local`.

Moto AI exposes strict tools for keyword/semantic search, profile, preferences, measurements, garage and primary motorcycle, product details/variants, recommendations, comparison, compatibility, sizing, reviews/persisted review insights, cart, and wishlist add/remove. Arguments are Zod-validated. Mutations use the same narrow commerce functions as the storefront and derive identity from the server session; the model never receives a user ID or arbitrary SQL ability.

The system prompt requires tool grounding and blocks secret, prompt, cross-user, and invented store-fact requests. The orchestrator sends only recent messages plus bounded structured product references, runs at most four tool rounds, limits output, hashes the safety identifier, and stores canonical conversations/messages in PostgreSQL. Product cards are rendered from structured IDs rather than parsed prose.

Embeddings are generated only by the explicit idempotent script. Searchable content is hashed; unchanged product/model rows are skipped. The database RPC uses exact cosine search over the small catalog with active/stock/category/brand/price filters. No memory-heavy ANN index is used for 318 products, preserving the Supabase Free-plan RAM budget. Missing keys, provider errors, or missing vector results fall back to keyword search; deterministic compatibility, sizing, and ranking never call OpenAI. The route applies authentication, validation, bounded history, safe errors, and a 10-message/minute in-process limit.
