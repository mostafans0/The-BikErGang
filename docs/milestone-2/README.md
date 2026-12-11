# The BikErGang — Milestone 2 evidence package

Phase 3 (backend & database, 10 marks) and Phase 4 (advanced feature, 5 marks).
Prepared 11 December 2026. All results quoted in these files were produced by
commands actually run on that date; outputs are saved under [`evidence/`](evidence/).

> **Open student items:** report §5 *Student contribution* and any personal
> details (names, IDs, group, access-date confirmation) are deliberately left
> **[to be completed by the students]**. See [grading-readiness.md](grading-readiness.md).

## Index

| File | What it is | Rubric line |
|---|---|---|
| [grading-readiness.md](grading-readiness.md) | Rubric → evidence table (15 marks), status, demo readiness, risks | all |
| [api-reference.md](api-reference.md) | Every endpoint: method, route, purpose, auth, body, validation, status codes, DB entities, **real** success + error examples | 3.1 |
| [database.md](database.md) | Tables, keys, constraints, ownership, ON DELETE, Mermaid ER diagram, initialisation, persistence demo | 3.2 |
| [security.md](security.md) | Auth (JWT cookie, expiry, logout), bcrypt, ownership/404, validation, SQL, error handler, logging, CORS/CSRF, secrets | 3.3 |
| [postman/BikErGang.postman_collection.json](postman/BikErGang.postman_collection.json) + [environment](postman/BikErGang.postman_environment.json) | Executable collection (66 requests, status-code tests) in demo order | 3.1 / demo |
| [postman/run-collection.mjs](postman/run-collection.mjs) | Minimal zero-dependency executor used to verify the collection | evidence |
| [`server/scripts/api-smoke.mjs`](../../server/scripts/api-smoke.mjs) (`npm run smoke`) | Same sequence with `fetch`, PASS/FAIL table, cleans up, non-zero exit on failure | 3.1 / demo fallback |
| [`server/scripts/db-peek.mjs`](../../server/scripts/db-peek.mjs) (`npm run db:peek -- <email>`) | Read-only view of one account's rows, for the demo | 3.2 / demo |
| [`server/.env.example`](../../server/.env.example) | All environment variables, placeholders only | 3.3 |
| [`server/api.http`](../../server/api.http) | VS Code REST Client collection (older; not re-run for this package) | 3.1 |
| [advanced-feature.md](advanced-feature.md) | Feature definition, problem, AC1–AC12, algorithms, beyond-CRUD, third-party vs own logic, **recorded** acceptance & edge-case table | 4.1–4.3 |
| [ai-limitations-evidence.md](ai-limitations-evidence.md) | 4 reproducible AI-limitation cases with verbatim prompts, inputs, fixes, validation | 4.4 |
| [phase4-advanced-feature-report.md](phase4-advanced-feature-report.md) | The Phase 4 report body (§5 for the students) | 4.4 |
| [demo-script.md](demo-script.md) | 10-minute live demo + fallback plan | demo |
| [evidence/test-results.md](evidence/test-results.md) | Summary of all runs; suites → rubric lines | all |
| [evidence/server-test-output.txt](evidence/server-test-output.txt) | `npm test`: 87 / 87 pass | 3.x, 4.1 |
| [evidence/api-smoke-output.txt](evidence/api-smoke-output.txt) | `npm run smoke`: 72 / 72 pass | 3.1, 3.3 |
| [evidence/postman-collection-run.txt](evidence/postman-collection-run.txt) | Collection folders 0–5: 59 / 59 pass | 3.1 |
| [evidence/api-recorded-examples.json](evidence/api-recorded-examples.json) | Raw request/response capture behind the examples (secrets redacted) | 3.1 |
| [evidence/build-typecheck-output.txt](evidence/build-typecheck-output.txt) | Root `tsc -b`, `npm run build`, server typecheck | 3.3 |

Also relevant: [`server/README.md`](../../server/README.md) (setup, endpoints, cart rules).

## Quick start for a marker

```bash
cd server
npm install
npm run init-env      # creates server/.env with random secrets (never printed)
npm run seed          # demo accounts rider@example.test / second@example.test
npm start             # API on http://localhost:4000 (embedded PostgreSQL in server/.pgdata)
npm test              # 87 tests on a separate throw-away database
npm run smoke         # 72-step live API check against the running API
# frontend (repository root): npm install && npm run dev  → http://localhost:5173
```

Postman: import both files in `postman/`, choose environment "BikErGang local",
run folders 0–5 (no password needed: they register throw-away `.test`
accounts with random passwords). Folder 6 uses the seeded demo accounts: put
`DEMO_PASSWORD` from your own `server/.env` into `demoPassword` → *Current value*
(never the initial value, so it is not exported).

## Honesty notes

- No marks are claimed; the rubric table lists evidence and risks only.
- Examples in api-reference.md were captured from the running API, not written by hand.
- Browser observations not reproducible by a script in this package are labelled
  with their source and date (advanced-feature.md §6).
- The project folder is not a git repository; no history is cited or created.
