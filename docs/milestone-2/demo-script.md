# Milestone 2 — 10-minute live demonstration script

Goal: show every assessed criterion live — a **successful workflow**, a
**rejected invalid request**, an **unauthorized attempt** (no session, and a
second account), **persistence**, and the **advanced feature + AI limitations**.
Timings are targets. Nothing here requires typing a password on screen in
plain text into a document: the demo password is `DEMO_PASSWORD` in
`server/.env` — read it privately beforehand; **do not display or say it**.

## Before the session (10 min, off-camera)

1. `cd server && npm run init-env` (only if `server/.env` does not exist), then `npm run seed`
   → demo accounts `rider@example.test` and `second@example.test`.
2. Terminal 1: `cd server && npm start` (API on :4000). Terminal 2 (root): `pnpm dev` (or `npm run dev`; Vite on :5173).
3. Terminal 3 ready in `server/` for `npm run db:peek -- rider@example.test` and `npm run smoke`.
4. Postman: import `docs/milestone-2/postman/BikErGang.postman_collection.json` and
   `BikErGang.postman_environment.json`; select environment **BikErGang local**.
   (Optional: put the demo password in `demoPassword` → **Current value** only.)
5. Browser (Chrome) with DevTools open on the **Network** tab, filter `api`,
   "Preserve log" on. Signed out.
6. Open in tabs: `docs/milestone-2/README.md`, `advanced-feature.md`,
   `ai-limitations-evidence.md`, `evidence/test-results.md`.
7. Dry run `npm run smoke` once → must end "72 passed, 0 failed".
   (Login/register are rate-limited to 20 attempts per 15 min per client; one
   smoke run uses 7 — do not run it repeatedly right before the demo.)

## 1. Successful workflow in the UI — 4 min (rubric 3.1, 3.2, 4.2)

| Step | Do | Point out |
|---|---|---|
| 1.1 | `/account` → sign in as `rider@example.test` | Network: `POST /api/auth/login` **200**; response headers `Set-Cookie: bg_session=…; HttpOnly; SameSite=Lax`; then `GET /api/auth/me` 200. "The token is an httpOnly cookie — page JavaScript cannot read it." |
| 1.2 | `/fitting-room` → profile (height/build) → choose jacket, trousers, boots, helmet; change a size to one off | Fit verdicts tight/good/loose, Size est., Look, grade, explanation. "Same engine runs on the server." |
| 1.3 | **Save** the outfit (name it, e.g. "Demo outfit") | `POST /api/outfits` **201**; response contains `scores` computed by the server and `assessment.pieces`. |
| 1.4 | `/outfits` (My outfits) → open it; **edit** an item's colour and size | `GET /api/outfits` 200; `PATCH /api/outfits/:id` **200** — score changes (re-scored on the server). |
| 1.5 | Back in the room (or from My outfits) → **Add outfit to cart** | One `POST /api/cart/outfit` **200** with `added` / `skipped`; toast "N added · M already in cart". |
| 1.6 | `/cart` → change a quantity, then **remove** a line | `PATCH /api/cart/items/:id` 200 (server `lineTotal`/`subtotal`); `DELETE /api/cart/items/:id` **204**. |
| 1.7 | Show the DB rows: Terminal 3 `npm run db:peek -- rider@example.test` | Rows in `outfits`, `outfit_items`, `cart_items` with the same ids as in DevTools. No password hash is printed. (Alternative: open `http://localhost:5173/api/cart` in a tab.) |
| 1.8 | `/outfits` → **delete** the demo outfit | `DELETE /api/outfits/:id` **204**; outfit_items go by `ON DELETE CASCADE`; cart lines stay (independent). |

## 2. Rejected invalid request — 1 min (rubric 3.1, 3.2)

Postman, folder **3. Invalid requests** (run folders 0–2 first, or the whole collection with the Runner):
- **"Cart: NEGATIVE quantity → 400"**: body `{"productSlug":"agv-horizon-leather-jacket","color":"Navy","size":"M","quantity":-1}` →
  `400 {"error":{"code":"VALIDATION_FAILED","message":"Some fields are invalid.","fields":{"quantity":"Quantity must be at least 1."}},"requestId":"…"}`.
- Then "INVALID colour", "UNKNOWN product", "Outfits: EMPTY name", "client-supplied price/scores".
- Point out: field-level messages, consistent error shape, no stack trace; the DB
  CHECK `cart_items_quantity` (1–99) would also refuse it ([database.md](database.md)).

## 3. Unauthorized attempts — 1.5 min (rubric 3.3)

- **No cookie → 401:** Postman folder 0 "UNAUTHORIZED: read cart with no cookie → 401"
  (`{"error":{"code":"UNAUTHENTICATED","message":"Sign in to continue."}…}`). In the
  browser: sign out, open `/garage` → asks to sign in; `/api/cart` in a tab → 401.
- **Second account → 404:** Postman folder 4 — user B reads / renames user A's
  outfit, changes / deletes A's cart line → all **404 "… not found."**, and in
  folder 5 A's outfit is unchanged. Explain the 404 policy (ids cannot be probed).
  With the seeded accounts: folder 6 "Second account reads the rider's bike → 404".
- **Logout revokes:** folder 5 "UNAUTHORIZED after logout → 401".

## 4. Persistence — 1 min (rubric 3.2)

1. Note an id in `/outfits` or `/cart` (or `db:peek`).
2. Terminal 1: **Ctrl+C**, wait until the process exits (it stops the embedded
   PostgreSQL cleanly), then `npm start` again.
3. Reload the browser: still signed in (cookie still valid), same outfit and cart
   lines, same ids. `db:peek` shows the same rows.
4. Mention the automated test "records persist across a full server + database restart".

## 5. Advanced feature and AI limitations — 2.5 min (rubric 4.1–4.4)

- **Working logic** ([advanced-feature.md](advanced-feature.md) §4): size bands,
  EU boot mapping, 60/40 scoring, server authority; 25 fit-engine tests pass.
- **End-to-end**: the outfit you just saved/added went browser → API → PostgreSQL
  (shown in §1). Recorded check: 5 cart rows, subtotal EGP 86,999, survived restart.
- **Acceptance & edge cases**: the §6 table — 25 engine tests, API tests, 12
  browser journeys, guest-cart merge ("9 items … moved into your account cart; 1 still needs a size or colour").
- **Third-party vs own logic**: §5 inventory (TripoSR, rembg, SAM, MB-Lab,
  three.js… vs fit engine, curation, projection/attach pipeline, cart integration).
- **AI limitations** ([ai-limitations-evidence.md](ai-limitations-evidence.md)), pick two:
  - Boots: rembg's SAM wrapper ORs candidate masks → whole pair; fix decodes candidates
    separately and scores them → 17/24 isolated, 15 integrated after visual review.
    Show `Desktop\bikergang-phase5-report-20261211-2014\03_SAM_single_boot_segmentation_17.png`.
  - Blurry gear: per-vertex colour; fix = photo projection with measured corr/IoU.
  - Helmet glass look: reflections baked into photos + clear coat; damping in `surface.ts`
    (`01_helmet_reflections_before_after.png`).
- **Student contribution (§5 of the report)**: each student speaks to their own
  part — **[to be completed by the students]**.

## Fallback plan (if something fails live)

| Failure | Fallback |
|---|---|
| API will not start ("port in use") | Another copy is running: use it, or set `PORT` in `.env`. "Cannot connect to its own database": see server/README.md → Troubleshooting. |
| Frontend / 3D page fails | Run the API part in Postman only; show the room with the phase screenshots (`Desktop\bikergang-phase5-report-20261211-2014\01_…png`, `02_…png`, `Desktop\bikergang-phase6-curated-20261211-2024\01_…png`). |
| Postman unavailable | `cd server && npm run smoke` — prints the 72-step PASS/FAIL table covering the same cases; or show [evidence/api-smoke-output.txt](evidence/api-smoke-output.txt). |
| Demo password unknown / seed missing | Use the Postman folders 0–5 (they register throw-away accounts, no password needed), or `npm run smoke`. |
| Rate limit hit (429 on login) | Wait 15 min or restart the API (limit is in memory); in the meantime show recorded outputs. |
| Everything fails | `cd server && npm test` (87 tests, own database, ~10 s) and the saved evidence in `evidence/`. |

## Close (15 s)

Point to [README.md](README.md) (index) and [../milestone-2/grading-readiness.md](grading-readiness.md) (rubric → evidence table).
