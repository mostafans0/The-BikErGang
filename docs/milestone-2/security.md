# Security and code quality (Milestone 2, Phase 3 — "Code quality & security")

Every statement below was checked against the code on 11 December 2026; the
"Evidence" column names the file and the test or live capture that shows it.
Live captures come from the smoke run
([evidence/api-smoke-output.txt](evidence/api-smoke-output.txt),
[evidence/api-recorded-examples.json](evidence/api-recorded-examples.json));
tests from [evidence/server-test-output.txt](evidence/server-test-output.txt).

## 1. Authentication

| Control | Implementation (verified) | Evidence |
|---|---|---|
| Session token | JWT, **HS256 pinned** on both sign and verify (`algorithms: ['HS256']`), payload `{ sub: userId, tv: token_version }`, signed with `JWT_SECRET` | `server/src/middleware/auth.ts`; test "a forged or tampered token is refused" |
| Expiry | `JWT_EXPIRES_MINUTES`, default **120 min** (allowed 5 – 10 080). The token's `exp` and the cookie's `Max-Age` are the same value. No refresh token. | `server/src/config.ts`; captured `Set-Cookie: … Max-Age=7200 …`; test "an expired token is refused" |
| Cookie | Name `bg_session`; **`HttpOnly`**, **`SameSite=Lax`**, `Path=/`, **`Secure` only when `NODE_ENV=production`** (development runs on plain http) | `auth.ts` `cookieOptions`; captured header `bg_session=<redacted>; Max-Age=7200; Path=/; Expires=…; HttpOnly; SameSite=Lax` |
| Token check per request | Signature + expiry, `sub` must be a UUID, **and** `tv` must equal the user's current `token_version` in the database (a deleted user or a revoked token → 401) | `auth.ts` `verify()` |
| Logout | `POST /api/auth/logout` (requires a session): `token_version = token_version + 1` (revokes **every** token issued so far, on every device) and clears the cookie (`Expires=Thu, 01 Jan 1970`) → `204` | `routes/auth.ts`; smoke step 72: the pre-logout cookie → `401 "Your session has ended…"`; test "logout revokes the token" |
| Passwords | **bcryptjs** 3.x, work factor **`BCRYPT_ROUNDS` = 12** by default (4–15 allowed; tests use 4). Only the hash is stored. Register requires ≥ 8 chars and ≤ 72 **bytes** (bcrypt's input limit — longer input is refused, not truncated). | `routes/auth.ts`, `config.ts`; test "the stored password is a bcrypt hash" |
| Login enumeration | Unknown e-mail is compared against a dummy hash, so both failures take similar time and return the same `401 "Incorrect e-mail or password."` | `routes/auth.ts`; test "wrong password and unknown e-mail give the same 401" |
| Brute force | `express-rate-limit`: **20 requests / 15 min per client** on register and login only (not on `/me` or logout) → `429` | `app.ts`; test "repeated login attempts are cut off with 429" |
| Password never returned | Responses use `publicUser()` = `{id, email, name, createdAt}` | test "register … never returns the password" |

## 2. Authorization / ownership

- `router.use(auth.requireAuth)` on the motorcycles, outfits and cart routers;
  logout also requires a session. Without a valid cookie → `401 UNAUTHENTICATED`.
- **Every** read/write is scoped: `WHERE id = $1 AND user_id = $2` (and
  `INSERT … user_id = req.userId`). `req.userId` comes only from the verified
  token, never from the body (strict schemas reject a `userId` field).
- **404 policy:** another user's record answers **`404 NOT_FOUND`**, exactly like
  a missing record, so ids of other users cannot be discovered. Captured with a
  second account (smoke steps 52–59): reading, renaming, deleting A's outfit;
  reading/deleting A's motorcycle; changing/deleting A's cart line; adding A's
  saved outfit to B's cart → all `404`, and A's outfit was unchanged afterwards
  (step 62).
- `POST /api/cart/outfit` with an `outfitId` checks ownership before reading the
  outfit's items.

## 3. Input validation

- **zod 4** schemas next to each route; **all body schemas are `.strict()`**, so
  unknown fields (`userId`, `scores`, `unitPrice`, …) → `400` with field `_`.
- Text is trimmed and length-checked in **characters** (code points), matching
  PostgreSQL `char_length()` (`server/src/validation.ts`).
- Business validation against the catalogue: outfit items (product exists, worn
  in that slot, colourway and size sold, one per slot — `outfitRules.ts`); cart
  variants (colour and size required when offered, exact match — `cartRules.ts`).
- The database repeats the rules as CHECK / UNIQUE constraints
  ([database.md](database.md)); a CHECK violation becomes `400`, not `500`.
- Body size: `express.json({ limit: '32kb' })` → `413`; malformed JSON → `400 INVALID_JSON`.
- Server-authoritative values: outfit scores and cart prices are computed on the
  server; the client cannot supply them.

## 4. SQL injection

All queries go through `pg` with `$n` placeholders. Interpolated fragments are
only code constants: column lists (`COLUMNS`, `COLS`, `SELECT`), the
`motorcycles` PATCH `SET` list built from a fixed key→column map (values still
`$n`), and `client.escapeIdentifier()` for the constant database name in
`CREATE DATABASE`. No request value is concatenated into SQL.

## 5. Errors — central handler

`server/src/middleware/errorHandler.ts` is the only place that writes error
responses: `{ "error": { "code", "message", "fields"? }, "requestId" }`.
- `AppError` (thrown by routes) → its status and safe message.
- `ZodError` → `400 VALIDATION_FAILED` with per-field messages.
- Body-parser errors → `400 INVALID_JSON` / `413` / `415`.
- PostgreSQL CHECK violation (`23514`) → `400`; known unique violations are
  translated to `409` in the routes.
- **Anything else → `500 INTERNAL_ERROR`, message "Something went wrong on our
  side. Please try again."** — no stack trace, SQL text, constraint name or
  error message reaches the client. The full error and stack are logged server-side
  with the request id. Tests: "malformed JSON → 400 with no stack trace",
  "an unexpected failure → generic 500 … no message, stack or SQL leaks".
- Unknown routes → `404` in the same shape. Startup config errors print *which*
  variables are wrong, never their values (`config.ts`).

## 6. Request logging

`server/src/middleware/requestLogger.ts` writes one JSON line per request when
the response finishes, and sets `X-Request-Id` on every response.

| Logged | **Not** logged |
|---|---|
| time, `requestId`, method, path (`originalUrl` **without** query string), status, duration (ms), signed-in `userId` (UUID or null), level (`error` for ≥ 500) | request bodies (passwords), cookies, `Authorization` headers, query strings, response bodies |

Test "every request was logged, and no password or token was" asserts that no
password, secret or `bg_session=` value appears in the captured logs. Note: the
user's UUID is logged (needed for auditing); no e-mail or name is.

## 7. CORS and CSRF

- **CORS:** `cors({ origin: FRONTEND_ORIGIN, credentials: true, methods: GET, POST, PATCH, DELETE })`
  — a single configured origin, no wildcard. Verified with `curl` on 11 Dec 2026:
  a preflight from `Origin: http://evil.example` gets
  `Access-Control-Allow-Origin: http://localhost:5173` (not its own origin), so
  the browser refuses it. Test "CORS allows only the configured frontend origin".
- **CSRF origin check** (`app.ts`): any `POST/PATCH/DELETE` with an `Origin`
  header different from `FRONTEND_ORIGIN` → `403 FORBIDDEN` *before* any route
  runs (CORS alone would not stop the request executing). Captured: smoke step
  19, `Origin: http://evil.example` → `403 "Requests from this origin are not allowed."`
  Requests **without** `Origin` (Postman, curl, tests) are allowed; they carry
  no ambient browser cookie. Together with `SameSite=Lax` this covers
  cross-site form posts.
- In development the Vite proxy forwards `/api` with the browser's
  `Origin: http://localhost:5173` (`changeOrigin: false`), which matches.

## 8. Other headers

`helmet()` (CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`,
`Referrer-Policy: no-referrer`, HSTS, …), `x-powered-by` disabled, ETags
disabled and **`Cache-Control: no-store`** on every response (account data is
never cached). Verified in the response headers of `GET /api/health`.

## 9. Secrets and configuration

- Configuration comes only from environment variables, validated at startup
  with zod (`server/src/config.ts`). `JWT_SECRET` must be ≥ 32 characters and is
  **refused if it is still the `replace-…` placeholder**.
- [`server/.env.example`](../../server/.env.example) lists every variable with
  placeholders only (`JWT_SECRET=replace-with-…`, `DEMO_PASSWORD=replace-with-a-demo-password`,
  `EMBEDDED_PG_PASSWORD=local-dev-only`).
- `npm run init-env` creates `server/.env` with a random 48-byte JWT secret,
  random embedded-DB password and random `DEMO_PASSWORD`; it never overwrites an
  existing `.env` and never prints the secrets.
- Root `.gitignore` ignores `.env`, `.env.*` (keeps `.env.example`) and
  `server/.pgdata*/`. **The folder is not a git repository**, so when zipping
  the submission `server/.env` and `server/.pgdata/` must be left out by hand
  (server/README.md → "Packaging the submission").
- Demo accounts use the reserved `.test` domain; the seed reads the password
  from `DEMO_PASSWORD` and never prints it. The Postman environment contains only
  a placeholder for it; the smoke runner generates random passwords and redacts
  them and cookies from all output.
- The embedded PostgreSQL listens on `127.0.0.1` only.

## 10. Code organisation (quality)

`server/src/`: `index.ts` (startup/shutdown), `app.ts` (middleware order),
`config.ts`, `db.ts`, `errors.ts`, `validation.ts`, `middleware/` (auth,
errorHandler, requestLogger), `routes/` (one file per resource), rules modules
(`outfitRules.ts`, `cartRules.ts`) that reuse the frontend's catalogue and fit
engine (one source of truth). Type-checked with TypeScript (`npm run typecheck`
passes — [evidence/build-typecheck-output.txt](evidence/build-typecheck-output.txt)).

## 11. Known limitations (honest list)

- `Secure` cookie flag is off outside production (needed for http://localhost).
- Rate limiting is in-memory and per IP; behind a reverse proxy, Express
  `trust proxy` would need to be configured (not set).
- Requests with no `Origin` header bypass the CSRF origin check by design
  (non-browser clients); protection for browsers relies on browsers always
  sending `Origin` on cross-origin state-changing requests, plus `SameSite=Lax`.
- No account deletion or password change endpoint.
- Malformed ids: `404` on motorcycles/outfits but `400` on cart lines (documented inconsistency).
