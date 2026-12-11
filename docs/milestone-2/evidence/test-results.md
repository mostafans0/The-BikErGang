# Test and build results — 11 December 2026

All outputs below were produced on 11 December 2026 (Windows 11, Node v24.19.0)
and saved unedited (colour codes stripped) next to this file.

| Command | Result | Raw output |
|---|---|---|
| `cd server && npm test` | **87 / 87 pass**, 17 suites, 0 fail, ~8.6 s (62 API tests on a real embedded PostgreSQL + 25 fit-engine tests) | [server-test-output.txt](server-test-output.txt) |
| `cd server && npm run smoke` (API on http://localhost:4000) | **72 / 72 steps pass**, exit code 0, cleanup done | [api-smoke-output.txt](api-smoke-output.txt) |
| Postman collection, folders 0–5, via `postman/run-collection.mjs` (minimal executor, **not** the Postman app or newman) | **59 / 59 requests pass all their tests**; folder 6 (seeded demo accounts) not run because it needs the real demo password | [postman-collection-run.txt](postman-collection-run.txt) |
| `npx tsc -b --noEmit` (repository root) | passes, exit code 0 | [build-typecheck-output.txt](build-typecheck-output.txt) |
| `npm run build` (root: `tsc --noEmit && vite build`) | passes, exit code 0; only Vite's "chunks larger than 500 kB" warning (`AvatarModel` 1.5 MB, `index` 0.8 MB) | same file |
| `cd server && npm run typecheck` | passes, exit code 0 | same file |

The API tests use their own throw-away database (`server/.pgdata-test`, port
54330), not the development data. The smoke run and the Postman run used
throw-away `…@example.test` accounts with random passwords generated at
runtime; everything they created was deleted, and both accounts were signed out.

## Suites → rubric lines

| Suite (file) | Tests | Supports |
|---|---|---|
| health and unknown routes (`api.test.ts`) | 2 | 3.1 API design (404 in standard shape) |
| authentication | 7 | 3.1 auth endpoints; 3.3 security (bcrypt hash stored, password never returned, same 401 for unknown e-mail/wrong password, strict bodies) |
| unauthorized access | 4 | 3.3 protected routes (401), forged and expired tokens; demo "unauthorized attempt" |
| motorcycles (garage) — CRUD, validation, ownership | 12 | 3.1 CRUD + status codes; 3.2 validation, unique rules, one-active-bike rule, concurrency; 3.3 ownership (404) |
| outfits — CRUD with server-side catalog validation and scoring | 11 | 3.1 CRUD; 3.2 data integrity; **4.1 working advanced logic / AC8** (server re-scoring, catalogue validation, EU boot sizes) |
| cart — persistent, variant-aware, priced by the server | 15 | 3.1 CRUD; 3.2 constraints in the DB itself (quantity range, one line per variant, cascade); 3.3 ownership; **4.2 end-to-end integration** (add outfit to cart, all-or-nothing) |
| errors and logging are safe | 7 | 3.3 central error handler (no stack/SQL), 413, safe logging (no password/token in logs), CSRF origin check, no-store caching, CORS single origin |
| rate limiting | 2 | 3.3 brute-force protection (429), `/me` never limited |
| sessions end properly, and data survives a restart | 2 | 3.3 logout revokes token; **3.2 persistence across a full server + database restart** (incl. cart) |
| AC1 … AC7 + edge cases (`fit-engine.test.ts`) | 25 | **4.1 working advanced logic; 4.4 acceptance & edge-case evidence** |

Smoke/Postman runs support: 3.1 (every endpoint exercised live with success
and error), the required **live-demo cases** (successful workflow, rejected
invalid requests, unauthorized attempts with no cookie and with a second
account → 404), and the "executable API collection" requirement.

## What these results do not show

- No frontend unit tests exist (`src/` has no test files); the browser behaviour
  is evidenced by the recorded journeys in [../advanced-feature.md](../advanced-feature.md) §6.
- `server/api.http` was not run in the VS Code REST Client for this package.
- The Postman collection was executed by a minimal shim, not inside Postman;
  cookie handling in the real Postman app was not observed here.
