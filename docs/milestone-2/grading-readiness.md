# Milestone 2 — Grading readiness audit

**Date:** 11 December 2026. **Scope:** Phase 3 (backend and database, 10 marks)
and Phase 4 (advanced feature, 5 marks), checked against the rubric.

## Final rubric table (evidence package, 11 December 2026 — evening)

No marks are awarded or predicted here; this table only maps each criterion to
evidence and states what is still open. Index of all files: [README.md](README.md).

| Criterion | Max | Evidence | Implemented | Tested | Documented | Demo readiness | Remaining risks |
|---|---|---|---|---|---|---|---|
| **3.1 Functionality & API design** | 4 | [api-reference.md](api-reference.md) (every endpoint: method, route, purpose, auth, body, success + error example captured live, status codes, validation, DB entities); [postman/](postman/) collection + environment; `npm run smoke` → [evidence/api-smoke-output.txt](evidence/api-smoke-output.txt) 72/72; [evidence/postman-collection-run.txt](evidence/postman-collection-run.txt) 59/59; API tests | Yes — 16 business endpoints + 4 auth | Yes (62 API tests, smoke, collection) | Yes (gap from §3.4 below now closed) | Ready ([demo-script.md](demo-script.md) §1–3) | Malformed id: `404` on motorcycles/outfits vs `400` on cart lines (inconsistent, documented). Collection verified with a shim, not inside the Postman app. `api.http` not run in REST Client. |
| **3.2 Database schema & data handling** | 4 | [database.md](database.md) (5 tables, PK/FK/CHECK/UNIQUE, ON DELETE, Mermaid ERD, init, persistence); `server/src/schema.sql`; restart test; `npm run db:peek` | Yes | Yes (restart test; DB-level constraint test for `cart_items`; API 400/409 tests for other tables) | Yes | Ready (§1.7, §4 of demo script) | DB-level CHECK tests exist only for `cart_items`; other tables' CHECKs verified by reading + API tests. Product catalogue is a JSON snapshot, not a table (documented trade-off). |
| **3.3 Code quality & security** | 2 | [security.md](security.md); `server/.env.example`; tests "errors and logging are safe", "rate limiting", logout revocation; smoke steps 7, 19, 52–59, 72 | Yes | Yes | Yes | Ready (§3 of demo script) | `Secure` cookie only in production; in-memory rate limit; no-`Origin` requests bypass the CSRF check by design. **Submission zip must exclude `server/.env` and `server/.pgdata/`** (not a git repo). |
| **4 — Evidence & student-contribution report** | 2 | [phase4-advanced-feature-report.md](phase4-advanced-feature-report.md); [ai-limitations-evidence.md](ai-limitations-evidence.md) (4 reproducible cases, verbatim prompts with timestamps, tool/model stated) | Report body done | n/a | §1–4, §6–7 done | Students must present §5 themselves | **§5 Student contribution is empty — [to be completed by the students].** Personal details (names, IDs) not filled in. Students should confirm the AI-access dates and say whether the pasted briefs were their own writing. |
| **4 — Working advanced logic** | 1 | [advanced-feature.md](advanced-feature.md) §4; `fit.ts`, `outfitRules.ts`; 25 fit-engine tests | Yes | Yes (25 + API AC8 tests) | Yes | Ready (§5) | Size bands are rules of thumb (no ground-truth fit data). `recommend.ts`, `explain.ts`, `share.ts`, `estimate.ts`, `curated.ts` have no automated tests. |
| **4 — End-to-end integration** | 1 | advanced-feature.md §6 rows 9–15; cart/outfit API tests; demo §1 | Yes | Yes (API tests) + recorded browser checks | Yes | Ready | Rows 12, 13, 15 are relayed observations from the project session (no screenshot in this folder). Photo measurement needs internet (MediaPipe from CDN; WASM 0.10.14 vs JS 0.10.35). |
| **4 — Acceptance & edge-case testing evidence** | 1 | advanced-feature.md §6 (30 recorded rows: engine tests, API tests, 12 browser journeys, pipeline metrics); [evidence/test-results.md](evidence/test-results.md) | Yes | Yes | Yes | Ready | The 12 browser journeys were recorded before the server cart existed; no Milestone 2 screenshots in `screenshots/` (phase-report images exist on the Desktop, outside the project folder). |
| **Total** | **15** | | | | | | |

### Open items for the students (do not delegate)
1. Write report §5 *Student contribution* in your own words, with evidence links.
2. Add personal details (names, student IDs, group) wherever the course template requires them.
3. Confirm the AI access dates (transcripts: 8–11 December 2026) and state who wrote the pasted briefs quoted in ai-limitations-evidence.md.
4. Optionally copy 3–4 Fitting Room screenshots (e.g. from `Desktop\bikergang-phase5-report-20261211-2014\`) into the project and cite them.
5. Before the demo: run `npm run seed`, then follow [demo-script.md](demo-script.md) once end to end.

### Remaining technical risks (not fixed, by instruction)
- Malformed-id status differs: `404` (motorcycles, outfits) vs `400` (cart lines).
- `server/api.http` never run in VS Code REST Client; the Postman collection was run with `postman/run-collection.mjs`, not in Postman itself.
- Throw-away test accounts (`smoke-…`/`postman-…@example.test`) cannot be deleted through the API (no delete-account endpoint).
- Login/register rate limit (20 / 15 min) can interfere if the smoke test or collection is run repeatedly right before the demo.

---

*The sections below are the earlier audit of the same day; statuses for 3.4 and 3.5 have been updated.*

**How this was checked.** The code was read, not assumed, and the commands below
were run on this date:

| Command | Result |
|---|---|
| `cd server && npm run typecheck` | passes, no errors |
| `cd server && npm test` | **87 / 87 pass**: 62 API tests on a real PostgreSQL, 25 fit-engine tests. Before this audit's changes: 71 / 71. |
| `npx tsc -b --noEmit` (root) | passes |
| `npm run build` (root) | passes (only Vite's usual "chunk larger than 500 kB" warning) |
| Manual browser run of the cart | Done against a separate local API and Vite instance with a throw-away `.test` account that was then deleted. Checked: guest cart merged once at sign-in; a line with no size kept as "Not saved to your account yet" and saved once a size was picked; quantity +/-, size change and remove persisted to PostgreSQL (checked with `GET /api/cart`); "Add outfit to cart" on My outfits skipped the jacket already in the cart and added the trousers; quick "Add" on a shop card while signed in asks for a size; after sign-out the guest cart was empty. |

**Status key:** **Verified** = implemented, and a test or a run on this date
shows it works · **Implemented, not verified** = the code is there but nothing
run on this date proves it · **Partial** · **Missing** · **Blocked** = needs the
student.

---

## Summary

| # | Criterion (marks) | Status | Main gap |
|---|---|---|---|
| 3.1 | Functionality & API design (4) | **Verified** | Only the cart and My outfits' "Add outfit to cart" were checked by hand in a browser on this date. Garage, Account and Fitting Room save are covered by API tests and code reading. |
| 3.2 | Database schema & data handling (4) | **Verified** | None found |
| 3.3 | Code quality & security (2) | **Verified** | None found |
| 3.4 | API documentation per endpoint | **Verified** (updated) | [api-reference.md](api-reference.md) now has a live-captured success and error example for every endpoint, incl. GET/DELETE of motorcycles and outfits and GET /api/auth/me. |
| 3.5 | Executable API collection | **Verified** (updated) | Postman collection executed (folders 0–5, 59/59) with `postman/run-collection.mjs`; `npm run smoke` 72/72. `api.http` still not run in REST Client. |
| 4.1 | Advanced feature: working logic (1) | **Verified** | None |
| 4.2 | End-to-end integration (1) | **Verified** | None |
| 4.3 | Acceptance & edge-case test evidence (1) | **Verified** | No screenshots of the feature for Milestone 2 (`screenshots/` only has Milestone 1) |
| 4.4 | Evidence / AI-limitations report (2) | **Blocked (student)** | §5 Student contribution is empty by design, and §4 still needs the access dates filled in |

---

## Phase 3 — Backend and database (10 marks)

### 3.1 Functionality & API design — 4 marks

| Requirement | Implementation | Files | Evidence | Status |
|---|---|---|---|---|
| ≥ 4 business endpoints with CRUD (auth does not count) | **16** business endpoints on 3 resources. Motorcycles: list, get, create, update, delete. Outfits: list, get, create, update, delete. Cart: get, add line, update line, delete line, add outfit, clear. | `server/src/routes/motorcycles.ts`, `outfits.ts`, `cart.ts` | `test/api.test.ts` "motorcycles", "outfits" and "cart" describe blocks | Verified |
| Authentication | JWT (HS256) in an httpOnly, SameSite=Lax cookie, Secure in production. bcrypt hashes. Logout bumps `token_version`, which revokes the token. | `server/src/middleware/auth.ts`, `routes/auth.ts` | Tests: register/login, forged token, expired token, logout revocation, rate limit | Verified |
| Suitable HTTP responses | 200/201/204/400/401/403/404/409/413/415/429/500 | `errors.ts`, `middleware/errorHandler.ts` | Tests assert each code. A generic-500 test was added in this audit. | Verified |
| End-to-end React integration | Account (`auth.tsx`), Garage, Fitting Room save, My outfits, and now the **Cart** (`store.tsx` uses `/api/cart` when signed in) | `src/lib/api.ts`, `src/auth.tsx`, `src/store.tsx`, `src/routes/*` | Cart: manual browser run (above). Others: API tests and code reading only. | Verified for the cart. Other pages not re-run by hand on this date. |

**Risk:** low. **Action:** before the demo, run the README "Live demonstration
script" once by hand in the browser.

### 3.2 Database schema & data handling — 4 marks

| Requirement | Implementation | Evidence | Status |
|---|---|---|---|
| ≥ 2 meaningful entities | 5 tables: `users`, `motorcycles`, `outfits`, `outfit_items`, `cart_items` | `server/src/schema.sql`; README "Database" | Verified |
| Persistent CRUD | Embedded PostgreSQL with its data on disk (`server/.pgdata`), or `DATABASE_URL` | Test "records persist across a full server + database restart", which now also checks the cart | Verified |
| Relationships | users 1─< motorcycles / outfits / cart_items; outfits 1─< outfit_items. FKs use `ON DELETE CASCADE`. | Cart test "the database enforces the rules too" checks the cascade | Verified |
| Validation | zod schemas (strict: unknown fields rejected) plus catalog checks (`outfitRules.ts`, `cartRules.ts`) | 400 tests for each resource | Verified |
| Integrity rules | CHECKs on every bounded field. Unique: e-mail, bike, one active bike, outfit name, one item per slot, one cart line per variant. Cart quantity is limited to 1–99. | API-level 409/400 tests for every unique rule. A direct database test (bad quantity, duplicate variant, cascade) exists for `cart_items` only; the CHECKs on the other tables were verified by reading `schema.sql` | Verified (cart by test; other tables by API tests + reading) |

**Risk:** low. **Action:** none.

### 3.3 Code quality & security — 2 marks

| Requirement | Finding | Status |
|---|---|---|
| Organisation | One file per route; middleware, config, db, errors and validation are separate; rules modules for outfits and the cart | Verified (read) |
| Protected operations | `r.use(auth.requireAuth)` on the motorcycles, outfits and cart routers | Verified: 401 tests on list/create of motorcycles and outfits, and on every cart endpoint |
| Secrets in env + `.env.example` with placeholders | `config.ts` checks the environment at startup and refuses the `replace-…` placeholder secret. `.env.example` has placeholders only. Root `.gitignore` ignores `.env` and keeps `.env.example`. | Verified (read) |
| Central error middleware | `middleware/errorHandler.ts`; routes throw `AppError` | Verified |
| Safe request logging | One JSON line per request: method, path, status, ms, userId, requestId. No bodies, cookies, auth headers or query strings. | Verified: test checks no password, secret or `bg_session=` reaches the logs. The manual-run API log was also grepped: no "password" or "bg_session". |
| Parameterized SQL | Every value goes through `$n`. The only interpolations are code constants (column lists, a `SET` list built from a fixed map) and `escapeIdentifier` for `CREATE DATABASE`. | Verified (grep + read) |
| Ownership | Every query has `AND user_id = $n`. Another user's record answers 404. | Verified: ownership tests for all three resources |
| Token expiry + logout documented | README "Authentication, token expiry and logout" | Verified |
| CORS restricted to the frontend | `cors({ origin: FRONTEND_ORIGIN, credentials: true })`. State-changing requests from another `Origin` get 403. | Verified: CORS and CSRF tests |
| No stack traces / secrets in responses | Generic 500 body; details go only to the server log | Verified: malformed-JSON test, and the new forced-500 test |
| Consistent error shape | `{ error: { code, message, fields? }, requestId }` everywhere, including 404 for unknown routes and 429 | Verified |
| Status codes 200/201/204/400/401/403/404/409/500 | All produced and tested | Verified |

**Risk:** low. **Action:** none.

### 3.4 API documentation — per endpoint

`server/README.md` has a table row for every endpoint (method, route, purpose,
auth, request body), a status-code table, the error format, and worked
success and error examples for: register, login, the 401 case, motorcycle
create/update/get-404/delete, outfit create/update, and **every cart endpoint**
(added in this audit).

**Gap:** not every endpoint has its own success **and** error example. Missing:
`GET /api/motorcycles`, `DELETE /api/motorcycles/:id` error,
`GET /api/outfits`, `GET /api/outfits/:id`, `DELETE /api/outfits/:id`, and
`GET /api/auth/me`. Their behaviour is covered by the tables, but a strict
reading of "success + error examples per endpoint" would mark this as partial.
**Risk:** medium (wording of the rubric). **Action:** add a short
request/response pair for each endpoint listed above (30 minutes).
**Update (evening):** done in [api-reference.md](api-reference.md), with
examples captured from the running API.

### 3.5 Executable API collection

`server/api.http` (VS Code REST Client) walks the whole API: auth, motorcycles,
outfits, and now cart blocks C1–C20. These cover success, 400 (missing size,
bad colour/size, unknown product, bad quantity, malformed id, invalid outfit
piece), 404 (another rider's line) and 401 (forged token, no session).

**Not verified:** the file was not run in REST Client during this audit. In
particular, C19 relies on an explicit `Cookie:` header taking precedence over
the extension's cookie jar. **Action:** run it once top to bottom against
`npm run seed` + `npm start`.
**Update (evening):** a Postman collection and a zero-dependency smoke runner
now cover the same sequence and were executed (see the final table above).

---

## Phase 4 — Advanced feature: 3D Virtual Fitting Room (5 marks)

| Requirement (marks) | Implementation | Evidence | Status |
|---|---|---|---|
| Working logic (1) | Deterministic fit-and-look engine `src/features/fitting-room/fit.ts`. The server re-validates and re-scores saved outfits (`server/src/outfitRules.ts`). | `server/test/fit-engine.test.ts`: 25 tests pass | Verified |
| End-to-end integration (1) | The same engine runs in the browser and on the server. Saved outfits are stored in PostgreSQL. The Fitting Room's "Add to cart" / "Add outfit to cart" now write to the server cart when signed in. Trying gear on never changes the cart. | API tests (AC8). Manual run of the outfit-to-cart flow (from My outfits). | Verified. The 3D page itself was not opened in this audit. |
| Acceptance & edge-case evidence (1) | AC1–AC8 in the report §2, and a test table in §6 | 25 engine tests + 5 API tests for AC8, all pass | Verified. **Gap:** no Milestone 2 screenshots of the feature. |
| Evidence / AI-limitations report (2) | `docs/milestone-2/phase4-advanced-feature-report.md` | §1–3, §6 and §7 are written. §4 records AI use and AI mistakes. | **Blocked:** §5 "Student contribution" is deliberately empty and **must be written by the student**. §4 has a placeholder for access dates that the student must fill in from their own records. |

**Risk:** high for the 2 report marks until §5 is written. **Actions (student
only, do not delegate):**
1. Write §5 in your own words: what you designed, decided, rejected and tested yourself.
2. Fill in §4's access dates from your own session history.
3. Take 3–4 screenshots of the Fitting Room (avatar dressed, fit verdicts, saved outfit, outfit added to cart) for §6.

The project folder is not a git repository, so there is no commit history to
cite. Do not back-date one.

---

## Changes made during this audit (11 December 2026)

- **New: persistent, variant-aware cart** (`cart_items` table; `GET/DELETE
  /api/cart`, `POST /api/cart/items`, `PATCH/DELETE /api/cart/items/:id`, `POST
  /api/cart/outfit`). The frontend store uses it when the rider is signed in.
  Rules and status codes are documented in `server/README.md` → "Cart".
- 15 cart API tests. The restart test now also checks the cart.
- 1 test for the generic 500 path, which had no test before.
- README, `api.http` and this file updated.

## Known limitations (honest list)

- Cart line ids that are not a UUID answer **400**, while motorcycles and outfits
  answer **404** for a malformed id. This was a deliberate choice for the cart
  and is documented, but the API is not uniform on this point.
- While the session check is in flight (a fraction of a second after page
  load), the guest cart is shown before the account cart replaces it.
- The merge at sign-in posts each guest line with its quantity, so a variant
  that is already in the account cart has its quantities **added**. Two tabs
  signing in at the same instant could each merge the same guest cart.
- "Place demo order" on the Cart page does not clear or submit the cart. It is
  a demo checkout, unchanged from before.
- The shop card's quick "Add" has no size picker. Signed in, it now refuses a
  sized product and links to the product page. Guests can still add without a
  size and choose one in the cart, as before.
