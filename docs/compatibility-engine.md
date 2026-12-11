# Compatibility engine

`features/compatibility` is the only fitment calculation used by product detail, recommendations, comparison, and Moto AI. It accepts a product/category, the authenticated rider's primary motorcycle, and persisted `compatibility_rules`; it never asks an LLM to infer fitment.

Rules are ranked deterministically: product beats category; model beats manufacturer; an exact year beats a closed range, which beats a one-sided range; remaining ties use lexical rule ID. Rules with an invalid state are ignored. A vehicle-scoped rule cannot match without an active motorcycle, while a genuinely unscoped Universal rule can. No match returns `Unknown` and “Compatibility could not be verified.”

```mermaid
flowchart TD
  P[Product and category] --> F[Load relevant rules]
  B[Primary motorcycle] --> M[Filter matching vehicle and year]
  F --> M
  M --> R[Rank specificity deterministically]
  R -->|match| S[Structured state, reason, rule, specificity]
  R -->|none| U[Unknown]
```

All five states are supported: Compatible, Universal, Adapter Required, Unknown, and Incompatible. The recommendation engine hard-excludes Incompatible candidates. Unit tests cover precedence, boundaries, every state, no motorcycle, no rule, malformed state, and stable ties.
