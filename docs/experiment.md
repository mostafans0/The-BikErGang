# Controlled experiment

Participants authenticate, read the study information, explicitly consent, and receive a pseudonymous code. Assignment is balanced and immutable. AI assignment is disabled unless an active task, OpenAI configuration, product embeddings, and the explicit Phase 3 live-verification flag all pass. Until then, all new participants receive CONTROL.

An HTTP-only session cookie identifies the active session, but every server read verifies session ownership and status in Supabase. The session condition must match the participant assignment by database trigger. CONTROL is blocked from semantic search, recommendations, and Moto AI at both page and service/API boundaries.

Completion requires a product that the participant actually viewed, compared, wishlisted, or selected. Task success is calculated from persisted task constraints and catalog facts. Duration uses server timestamps. Questionnaire values are constrained to 1–5. Admin exports contain pseudonymous codes, never profiles, emails, or display names.

```mermaid
flowchart LR
  R[Readiness gate] --> C[Explicit consent]
  C --> A[Balanced immutable assignment]
  A --> I[Condition-isolated session]
  I --> V[Verified selection and questionnaire]
  V --> D[Descriptive summaries and Welch test]
```

The dashboard reports group counts, completion/task-success rates, descriptive statistics, sample SD, 95% t intervals, Cohen's d, Welch degrees of freedom, and a two-sided Welch t-test p-value. Inferential output remains unavailable until each condition has at least two completed observations; small samples must be interpreted cautiously.
