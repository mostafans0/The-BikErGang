# Thesis notes

## Problem and contribution

Motorcycle gear choice combines ordinary commerce preferences with safety-relevant fitment, sizing, use-case, weather, and budget constraints. MotoMatch contributes a working research platform that keeps these decisions in deterministic, inspectable domain engines while using an LLM only as a grounded conversational orchestrator. The same services drive product pages, comparison, recommendations, and Moto AI, reducing disagreement between interfaces.

The implementation also contributes an auditable study surface: explicit consent, pseudonymous participant codes, balanced immutable assignment, server-enforced condition isolation, validated event capture, immutable task/version context, export, descriptive summaries, confidence intervals, effect size, and a two-sided Welch t-test.

## Design rationale

Compatibility never comes from model inference. Sizing exposes evidence and missing measurements. Recommendation component scores and explanations share one versioned calculation. Semantic retrieval is an exact pgvector scan because 318 products do not justify a memory-consuming ANN index on the Supabase Free plan. Review intelligence is deterministic and persisted rather than generated during rendering. OpenAI failures fall back without changing catalog truth.

## Evaluation protocol

Freeze task wording, consent version, recommendation weights, review-analysis version, and deployment commit before recruitment. Enable AI assignment only after live OpenAI smoke testing and all 318 embeddings pass integrity checks. Report assignment and completion counts, exclusions, missing data, completion/task-success rates, duration and questionnaire summaries by condition, 95% intervals, Cohen's d, Welch degrees of freedom, and the two-sided p-value. Interpret small samples and multiple endpoints cautiously.

## Evidence boundary

Engineering tests establish software behavior, not user-study benefit. The hosted database currently contains zero real experiment participants/results. Therefore no claim about AI effectiveness, participant satisfaction, decision quality, or statistical significance is made. The 636 review-analysis rows cover imported approved catalog-review fixtures and are not participant evidence.

## Reproducibility and privacy

Use the pseudonymous exports and `scripts/research-analysis/analyze.py`; retain the frozen configuration and exact commands with the thesis appendix. Do not export profiles, emails, names, or AI conversation text as participant data. Follow the deletion/retention policy approved for the study and disclose failures, deviations, and exclusions.
