# Payment testing

Both integrations are intentionally restricted to non-production provider credentials.

## Environment

Copy the payment variables from `.env.example` to `.env.local` and obtain values from the provider test dashboards. Never commit `.env.local`.

Paymob requires test Secret Key, Public Key, card Integration ID, and HMAC secret. `PAYMOB_MODE` must remain `test`. Paymob Egypt uses the regional host `https://accept.paymob.com`; test versus live behavior is controlled by matching test keys and Integration IDs.

Fawry requires a staging merchant code and security key. `FAWRY_MODE` must remain `staging`, and the default staging host is `https://atfawry.fawrystaging.com`.

## Public callbacks

Set `NEXT_PUBLIC_APP_URL` to a public HTTPS origin. Configure these provider callback URLs:

- Paymob transaction callback: `{NEXT_PUBLIC_APP_URL}/api/payments/paymob/webhook`
- Paymob browser return: `{NEXT_PUBLIC_APP_URL}/api/payments/paymob/return`
- Fawry order notification: `{NEXT_PUBLIC_APP_URL}/api/payments/fawry/webhook`

For local work, use a deployed preview or a secure development tunnel and update `NEXT_PUBLIC_APP_URL`. Do not hardcode tunnel addresses.

## Automated verification

```text
pnpm test
pnpm typecheck
pnpm lint
pnpm test:hosted
```

The unit suite uses controlled HTTP responses and never calls provider production services. Hosted tests verify Supabase ownership, mutation denial, callback idempotency, and amount rejection.

## Provider smoke tests

```text
pnpm test:paymob
pnpm test:fawry
```

Each command exits successfully with a skipped message when its provider credentials are absent. Each command refuses to run if its mode is not `test` or `staging`. When configured, it creates only a low-value provider test/staging request. Complete any hosted card interaction with the provider-designated test credentials; never enter real card details.

Verify the resulting attempt in the customer order page and the admin payment history. A browser return alone must leave the attempt pending or processing until the verified server callback arrives.
