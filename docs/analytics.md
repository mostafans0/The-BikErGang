# Analytics

Phase 4 uses a canonical event taxonomy in `features/analytics/events.ts`. Browser events enter through validated same-origin route handlers and trusted server mutations use the same service. When an authenticated participant has an active experiment cookie, the service mirrors the event into `experiment_events` with the verified server-side session ID.

The admin dashboard applies one All time, 30 day, or 7 day boundary consistently to orders, profiles, events, searches, recommendation activity, AI messages, and review processing. Empty periods show zero or an explicit no-activity message. Search zero-result rate is zero-result searches divided by searches. Recommendation CTR is clicked events divided by viewed events. Gross order value excludes cancelled orders and is not presented as collected revenue.

The design is compatible with Supabase Free: compact JSON metadata, indexed time and foreign-key columns, no continuous aggregation worker, and bounded admin queries. If volume grows, the first upgrade is daily rollups rather than collecting more raw event detail.

```mermaid
flowchart LR
  B[Browser validated events] --> S[Canonical analytics service]
  T[Trusted server mutations] --> S
  S --> U[user_events]
  S --> X[Owned active experiment mirror]
  U --> A[Bounded admin aggregations]
  X --> A
  A --> D[Time-filtered dashboard and export]
```
