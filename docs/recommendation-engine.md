# Recommendation engine

MotoMatch first removes inactive/unavailable candidates, explicit Incompatible fitment, and any user-requested category, brand, maximum price, weather, style, or size mismatch. Remaining candidates receive normalized component scores.

| Component | Weight | Method |
|---|---:|---|
| Compatibility | 0.20 | Compatible 1, Universal .9, Adapter Required .55, Unknown .4, Incompatible 0 |
| Semantic | 0.20 | Normalized cosine similarity; neutral .5 when absent |
| Budget | 0.15 | 1 within budget, then linear decay to 0 at 175% of budget |
| Riding style | 0.15 | Normalized tag overlap; neutral .5 without rider data |
| Preferences | 0.10 | Mean brand, material, color, and aesthetic signals |
| Behavioral | 0.10 | Real category affinity; neutral .5 without history |
| Reviews | 0.05 | Bayesian mean with rating 4 / weight 10 prior, normalized to 0–1 |
| Weather | 0.05 | Normalized suitability overlap; neutral .5 without rider data |

The weighted sum is stored on a 0–1 scale. Ties resolve by review component and then product ID, so identical inputs produce identical output. Explanations are structured strengths, compromises, and evidence derived from the same scores and facts.

```mermaid
flowchart LR
  C[Bounded candidates] --> H[Hard eligibility filters]
  H --> S[Eight deterministic scorers]
  S --> W[Versioned weighted sum]
  W --> E[Reasons and compromises]
  E --> P[Runs, results, and interaction events]
```

Authenticated runs persist the config version, weights, request context, primary motorcycle, component scores, rank, reasons, and compromises. Generated, viewed, clicked, compared, wishlisted, and added-to-cart events are captured; the API also validates selected events for later final-selection flows. Anonymous use remains functional without claiming personal persistence.
