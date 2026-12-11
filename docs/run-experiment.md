# Experiment runbook

## 1. Readiness gate

1. Obtain study/ethics approval and freeze consent text, task wording, exclusion policy and retention period.
2. Deploy the exact tested build and record its revision, database migration list, recommendation configuration and review-analysis version.
3. Configure the server-only OpenAI key, generate embeddings, run the live smoke test, validate exactly 318 current embeddings, then set `PHASE3_LIVE_AI_VERIFIED=true` and redeploy.
4. Confirm the admin dashboard reports the active task and AI assignment ready. If any prerequisite fails, keep the flag false and do not recruit a two-condition sample.
5. Run the complete verification command list from the README and a manual CONTROL/AI rehearsal using non-study accounts; remove rehearsal rows before recruitment.

```mermaid
flowchart TD
  C[Consent accepted] --> P[Pseudonymous participant]
  P --> A[Balanced immutable assignment]
  A --> S[Owned timed session]
  S --> E[Validated events and product evidence]
  E --> Q[Selection and 1-5 questionnaire]
  Q --> X[Pseudonymous export]
  X --> R[Reproducible analysis and caveated report]
```

## 2. Data collection

- Recruit according to the approved protocol. Do not alter assignment manually.
- Monitor condition counts, completion, system failures and readiness without examining outcomes to tune the system mid-study.
- Record outages/deviations. Pause recruitment if provider, embeddings, task configuration or deployment changes.
- Never seed, backfill or edit participant outcomes. Exclude only according to the frozen policy and report all exclusions.

## 3. Export and analysis

Use the admin experiment export. Store it access-controlled. The participant export is pseudonymous; verify it contains no profile/email/name. Reproduce descriptive results with:

```bash
python scripts/research-analysis/analyze.py participants.csv --events events.csv --output research-summary.json
```

The dashboard provides versioned descriptive statistics, 95% t intervals, Cohen's d and a two-sided Welch comparison. Inferential results remain unavailable with fewer than two completed observations per condition. Report sample sizes, missingness and exact denominators for every metric.

## 4. Current evidence boundary

At final engineering audit there are zero real participants and zero results. AI assignment is disabled because the OpenAI key, 318 embeddings and live-verification flag are not all present. Therefore this runbook describes future collection; it does not imply a completed study or any AI-effect claim.
