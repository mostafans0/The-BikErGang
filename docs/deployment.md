# Production deployment

## Live site

- Canonical URL: `https://bikergang.vercel.app`
- Host: Vercel (Hobby plan)
- Deployment type: CLI deployment (`vercel deploy --prod`) from the project directory; no Git repository is connected, matching the project's existing no-Git workflow
- Framework: Next.js 16, detected via `vercel.json` (`"framework": "nextjs"`) — set explicitly because a project created ahead of the first deploy otherwise defaults to "Other" and serves static files instead of routing to the Next.js server functions
- Proxy (formerly `middleware`) deploys as a native Vercel function alongside the app; no separate edge-bundling step is required (this is what Netlify's local Deno/eszip bundler could not produce on Windows)
- Database and authentication: Supabase project `wjjdenzndxbtfdzbddco`

## Required Vercel environment variables

Configure these in the Vercel project (Production and Preview) rather than committing them:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` as a server-only secret
- `NEXT_PUBLIC_APP_URL=https://bikergang.vercel.app`
- `PRESENTATION_MODE=true`
- `ALLOW_PRESENTATION_MODE_IN_PRODUCTION=true`
- `PRESENTATION_PAYMOB_SCENARIO=success`
- `PRESENTATION_FAWRY_SCENARIO=pending`
- `CRON_SECRET` — authenticates the daily `/api/cron/payments-sweep` request (Vercel sends it automatically as a Bearer token for its own Cron invocations once this is set)

Do not add real Paymob or Fawry credentials for presentation mode. The service-role key must remain server-only and must never use a `NEXT_PUBLIC_` prefix. OpenAI variables (`OPENAI_API_KEY`, `OPENAI_CHAT_MODEL`, `OPENAI_EMBEDDING_MODEL`) stay unset until that integration is enabled.

## Supabase Auth

The production Site URL is `https://bikergang.vercel.app`. The redirect allowlist contains the production wildcard plus explicit `/auth/callback` and `/reset-password` routes. Local development remains allowed through `http://localhost:3000/**` and the existing localhost callback/reset entries. The prior Netlify hostname was removed from the allowlist since Vercel is now canonical.

MFA (TOTP enroll/verify), email confirmation (`mailer_autoconfirm: false`), SMTP rate limiting, and OTP length were left untouched — only `site_url` and `uri_allow_list` were changed. RLS, pgvector, `product_embeddings`, and semantic-search code were not touched by this migration.

## Release workflow

1. Run type checking, linting, unit tests, and a production build.
2. `vercel deploy --prod` from the project root — this builds remotely on Vercel's Linux infrastructure (avoiding any local/Windows build-tooling issues) and aliases the result to the production domain.
3. Confirm the deploy's `readyState` is `READY` and `target` is `production` via `vercel inspect`.
4. Spot-check the public site (homepage, shop, auth, admin, presentation payment flows) before treating a deploy as final.

## Netlify status

The previous Netlify deployment (`thebikergang.netlify.app`) is left running as a fallback and has not been deleted. It is no longer referenced by `NEXT_PUBLIC_APP_URL` or the Supabase Auth configuration. Its unresolved issue — the local Windows Deno/eszip edge-function bundler stalling — does not apply on Vercel and was not something a code change fixed; it was made moot by changing platforms.

## Free-plan operations

Keep catalog reads paginated, product media outside PostgreSQL, telemetry metadata compact, and raw-event retention bounded. Monitor the Supabase Free allowances: 500 MB database, shared 500 MB RAM, 5 GB egress, 5 GB cached egress, and 1 GB file storage. Vercel Hobby usage should be monitored similarly; no paid Vercel or Supabase feature was enabled for this migration.
