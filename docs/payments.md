# Payments

## Architecture

The storefront uses one normalized payment boundary under `features/payments`. Checkout and order pages do not implement provider-specific business rules. Paymob and Fawry adapters create provider sessions and verify provider events; the payment service persists attempts and applies normalized events to Supabase.

```mermaid
flowchart TD
  Customer --> Checkout
  Checkout --> Service[Payment Service]
  Service --> Paymob
  Service --> Fawry
  Paymob --> Provider[Provider test environment]
  Fawry --> Provider
  Provider --> Callback[Verified callback or status result]
  Callback --> Service
  Service --> Supabase
  Supabase --> Order[Order payment status]
```

## Payment attempts

`payments` stores every attempt separately, so an order can be retried with either provider without overwriting history. Provider secrets and card details are never stored. `payment_webhook_events` stores one event key and payload hash per accepted callback for idempotency.

Normalized states are `PENDING`, `PROCESSING`, `PAID`, `FAILED`, `EXPIRED`, and `CANCELLED`. Provider strings are converted at the adapter boundary. The order row contains only the current normalized summary in lowercase.

## Paymob flow

The Paymob adapter calls the current Intention API with the server-calculated EGP minor-unit amount, test Integration ID, order items, billing data, callback URL, return URL, and a unique attempt reference. The customer is redirected to Unified Checkout with the returned client secret. The browser return is only navigation; it never confirms payment. A transaction callback must pass Paymob SHA-512 HMAC verification before it can update Supabase.

## Fawry flow

The Fawry adapter calls the staging PayAtFawry charge API. It uses the documented SHA-256 material: merchant code, merchant reference, customer profile ID, payment method, two-decimal amount, and security key. The returned Fawry reference is persisted and displayed in the order UI. Notifications and status responses are signature-verified before normalized events are applied.

## Security and integrity

- Provider secrets are server-only environment values.
- Customers may read attempts attached to their own orders but cannot insert or update payment records.
- Admins may inspect attempts; only the service role can execute the verified-event function.
- The atomic database function locks the attempt, verifies provider/reference/amount/currency, inserts a unique event key, and then updates payment and order state.
- A repeated event is an accepted no-op. A paid attempt cannot be downgraded by a later event.
- PAN and CVV are handled only by hosted provider flows and are never accepted, persisted, or logged by this application.

## Order and inventory behavior

An order is created before provider initiation. The existing checkout transaction validates stock, creates immutable item snapshots, and deducts inventory once. That deduction acts as the order's stock reservation. Provider success does not deduct stock again. A failed or expired attempt does not release the reservation because the same order remains retryable with another attempt. The atomic admin cancellation function restores each order-item quantity once, cancels unfinished attempts, and refuses to cancel a paid order without a separate refund workflow.

Order creation and payment confirmation are distinct. Only a verified provider event can set payment status to paid and confirm a pending order.

## Expiry and reconciliation

`GET /api/cron/payments-sweep` runs daily via Vercel Cron (see `vercel.json`), authenticated by comparing the request's `Authorization` header against `CRON_SECRET` — Vercel attaches this header automatically for its own scheduled invocations. It does two things:

- `expire_stale_payments()` (a `security definer` Postgres function, same locking/idempotency pattern as `apply_verified_payment_event`) transitions any `PENDING`/`PROCESSING` attempt whose `expires_at` has passed to `EXPIRED`, and downgrades the order's `payment_status` to match. Today this only affects Fawry attempts, since the Fawry adapter is the only one that sets `expires_at` (a 48-hour reference window); Paymob intentions don't currently carry an expiry.
- `reconcilePendingPayments()` re-polls any attempt older than 10 minutes still `PENDING`/`PROCESSING` via the provider's `getPaymentStatus`, in case its webhook was lost, and applies the result through the same `apply_verified_payment_event` path used by real callbacks. Only `FawryProvider` implements `getPaymentStatus` today — Paymob reconciliation would need a transaction-inquiry adapter method, which hasn't been added or verified against a live Paymob sandbox.

Both operations are safe to run unconfigured or against presentation-mode data: `PresentationPaymentProvider` doesn't implement `getPaymentStatus`, so reconciliation is a no-op for presentation attempts, and the expiry sweep only touches rows that were already stale by wall-clock time regardless of mode.
