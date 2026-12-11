# Presentation payments

The payment presentation path exists so the complete customer and admin payment journey can be shown when external credentials are unavailable. It creates real orders and payment attempts in Supabase and uses the existing inventory, retry, account, and admin flows. Only the external provider decision is replaced.

## Configuration

```env
PRESENTATION_MODE=true
PRESENTATION_PAYMOB_SCENARIO=success
PRESENTATION_FAWRY_SCENARIO=pending
ALLOW_PRESENTATION_MODE_IN_PRODUCTION=false
```

Presentation mode defaults off. In `NODE_ENV=production`, it remains disabled unless `ALLOW_PRESENTATION_MODE_IN_PRODUCTION=true` is also explicitly set. These variables are server-only.

Supported scenarios are `success`, `failure`, and `pending`. Paymob defaults to success; Fawry defaults to pending. Paymob success and failure begin as Processing and then persist their final state. Fawry creates a stable application-owned payment reference and stays pending until an administrator confirms, fails, or expires the attempt.

Provider transaction IDs remain null when the external provider was not called. The real Paymob and Fawry adapters, signatures, webhook handlers, and callback verification remain separate and unchanged.

## Admin controls

On Admin → Orders, eligible payment attempts show Confirm Payment, Mark Failed, and Mark Expired. Every action rechecks administrator access and only operates on attempts tagged for presentation control. Repeating a final-state action is an idempotent no-op.

## Switching to real providers

Set `PRESENTATION_MODE=false`, configure the provider credentials documented in `docs/payments.md`, restart the application, and run the provider smoke checks.

## Reset

Run `npm run presentation:reset`. This only resets payment attempts tagged for presentation control and their orders. It does not touch the catalog, reviews, unrelated users, recommendations, or inventory.
