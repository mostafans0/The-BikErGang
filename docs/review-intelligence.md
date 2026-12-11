# Review intelligence

Only approved reviews are processed. `pnpm run reviews:process` applies a deterministic, versioned lexicon across ten supported themes: Comfort, Protection, Durability, Value, Sizing, Ventilation, Waterproofing, Styling, Installation Difficulty, and Build Quality.

Every record stores the review ID, product ID, content hash, analysis version, provider, processing time, compact theme scores, and an extractive-style summary. An unchanged hash/version is skipped, so reruns are incremental. Product pages and Moto AI read persisted analysis only; they do not analyze reviews during page rendering and they show an honest unavailable state where analysis is missing.

These outputs are signals, not ground-truth claims. Sentiment combines review rating with explicit positive/negative terms and should be described as deterministic thematic evidence.
