# Size recommendation

`features/sizing` uses persisted measurements and the most specific applicable chart: product, then brand, then category. Supported dimensions are chest, waist, sleeve, height, and weight. Each available dimension scores 1 inside its range; outside it scores `max(0, 1 - distance / max(range width, 4))`. The size score is the mean of available dimensions. Slim or Relaxed preference adds at most 0.08 based on the rider's position within chest/waist ranges; Regular adds zero.

Sizes are ordered by score, measurement coverage, chart display order, then label. Confidence is deterministic: `(.7 × best score + .3 × clamp(4 × separation)) × (.65 + .35 × coverage)`. The result includes up to two alternatives, evidence sentences, missing dimensions, chart identity, and the manufacturer-variation disclaimer.

No measurements, no chart, no overlapping dimensions, and malformed chart ranges return an honest unavailable result. Product detail, comparison, and Moto AI all call this same service. Tests cover clear and boundary matches, between sizes, fit adjustments, partial measurements, no measurements, no chart, and malformed charts.

```mermaid
flowchart LR
  M[Persisted rider measurements] --> C[Most-specific valid chart]
  C --> S[Per-dimension range scores]
  M --> S
  S --> F[Fit preference adjustment]
  F --> R[Ranked size, confidence, alternatives]
  R --> E[Evidence, missing fields, disclaimer]
```
