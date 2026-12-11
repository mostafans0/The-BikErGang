# The BikErGang API — endpoint reference (Milestone 2, Phase 3)

Base URL in development: `http://localhost:4000` (the Vite dev server on
`http://localhost:5173` proxies `/api` to it). Source: `server/src/app.ts` and
`server/src/routes/*.ts`.

**Where the examples come from.** Every success and error example below was
captured from the running API on **11 December 2026, 19:34 UTC** by
`server/scripts/api-smoke.mjs --record` (two throw-away `smoke-…@example.test`
accounts, random passwords generated at runtime and never stored; all data was
deleted afterwards). The full raw capture is in
[`evidence/api-recorded-examples.json`](evidence/api-recorded-examples.json)
(passwords and cookies redacted). Long arrays are shortened with `…` here;
nothing else was edited. `requestId` values are real but differ on every call.

## Conventions

| Topic | Rule (verified in code) |
|---|---|
| Format | JSON request and response bodies; `Content-Type: application/json`. Body limit 32 kB (`413` above that). |
| Authentication | Session cookie `bg_session` (httpOnly JWT) set by register/login. Postman, browsers and the smoke runner resend it automatically/manually. See [security.md](security.md). |
| Auth requirement | **Public**: `/api/health`, `/api/auth/register`, `/api/auth/login`, `/api/auth/me`. **Signed in**: `/api/auth/logout` and every `/api/motorcycles`, `/api/outfits`, `/api/cart` route (`router.use(auth.requireAuth)`). |
| Unknown fields | Every body schema is `.strict()`: an unknown key (e.g. a client-sent `scores` or `unitPrice`) → `400` with field `_`. |
| Ownership | Every query on a user's records has `AND user_id = $n`. Another user's record answers **`404`**, the same as a record that does not exist, so ids cannot be probed. |
| CSRF | A state-changing request (`POST/PATCH/DELETE`) whose `Origin` header is present and is not `FRONTEND_ORIGIN` → `403 FORBIDDEN`. Requests without `Origin` (Postman, curl) are allowed. |
| Rate limit | `POST /api/auth/register` and `/login`: 20 attempts per 15 min per client → `429 TOO_MANY_REQUESTS`. |
| Error shape | `{ "error": { "code", "message", "fields"? }, "requestId" }` from the central handler (`server/src/middleware/errorHandler.ts`). |

### Status codes used

| Code | `error.code` | When |
|---|---|---|
| 200 | – | Read / update / add-again succeeded |
| 201 | – | Created (register, motorcycle, outfit, new cart line) |
| 204 | – | Deleted / logged out (no body) |
| 400 | `VALIDATION_FAILED`, `INVALID_JSON`, `BAD_REQUEST` | Invalid body, unknown field, catalog mismatch, malformed cart line id, empty PATCH |
| 401 | `UNAUTHENTICATED` | No cookie, forged/expired token, token revoked by logout, wrong login |
| 403 | `FORBIDDEN` | State-changing request from a foreign `Origin` |
| 404 | `NOT_FOUND` | Record does not exist **or belongs to another user**; unknown route |
| 409 | `CONFLICT` | Duplicate e-mail, duplicate bike, duplicate outfit name, concurrent cart change |
| 413 | `PAYLOAD_TOO_LARGE` | Body > 32 kB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Unsupported body encoding |
| 429 | `TOO_MANY_REQUESTS` | Login/register rate limit |
| 500 | `INTERNAL_ERROR` | Unexpected bug — generic message only, details only in the server log |

### Endpoint index

| # | Method | Route | Auth | Purpose | DB entities |
|---|---|---|---|---|---|
| H1 | GET | `/api/health` | Public | Liveness + DB check (`SELECT 1`) | – |
| A1 | POST | `/api/auth/register` | Public | Create account and sign in | `users` (INSERT) |
| A2 | POST | `/api/auth/login` | Public | Sign in | `users` (SELECT) |
| A3 | POST | `/api/auth/logout` | Signed in | Revoke all tokens, clear cookie | `users` (UPDATE `token_version`) |
| A4 | GET | `/api/auth/me` | Public (answers either way) | Current user or `null` | `users` (SELECT) |
| M1 | GET | `/api/motorcycles` | Signed in | List my garage | `motorcycles` |
| M2 | GET | `/api/motorcycles/:id` | Signed in | One of my bikes | `motorcycles` |
| M3 | POST | `/api/motorcycles` | Signed in | Add a bike | `motorcycles` (INSERT, maybe UPDATE active) |
| M4 | PATCH | `/api/motorcycles/:id` | Signed in | Change a bike | `motorcycles` |
| M5 | DELETE | `/api/motorcycles/:id` | Signed in | Remove a bike | `motorcycles` |
| O1 | GET | `/api/outfits` | Signed in | List my saved outfits | `outfits`, `outfit_items` |
| O2 | GET | `/api/outfits/:id` | Signed in | One saved outfit | `outfits`, `outfit_items` |
| O3 | POST | `/api/outfits` | Signed in | Save a Fitting Room outfit (server scores it) | `outfits`, `outfit_items` (INSERT, one transaction) |
| O4 | PATCH | `/api/outfits/:id` | Signed in | Rename / replace items / measurements (re-scored) | `outfits`, `outfit_items` |
| O5 | DELETE | `/api/outfits/:id` | Signed in | Delete outfit (items cascade) | `outfits` → `outfit_items` |
| C1 | GET | `/api/cart` | Signed in | My cart, priced by the server | `cart_items` |
| C2 | POST | `/api/cart/items` | Signed in | Add a variant (or raise its quantity) | `cart_items` (UPSERT) |
| C3 | PATCH | `/api/cart/items/:id` | Signed in | Change quantity / colour / size (may merge) | `cart_items` |
| C4 | DELETE | `/api/cart/items/:id` | Signed in | Remove one line | `cart_items` |
| C5 | DELETE | `/api/cart` | Signed in | Empty my cart | `cart_items` |
| C6 | POST | `/api/cart/outfit` | Signed in | Add a whole outfit in one transaction | `cart_items`, reads `outfits`/`outfit_items` |

That is **16 business endpoints** (M1–M5, O1–O5, C1–C6) plus 4 auth endpoints and a health check.

---

## Health

### H1 `GET /api/health`
Public. No body. **200** `{"status":"ok"}`. If the database is unreachable the
query throws and the central handler answers a generic `500`.

---

## Authentication

### A1 `POST /api/auth/register` — create an account
- **Auth:** public (rate-limited). **Success:** `201`, sets `bg_session` cookie.
- **Body:** `name` (string, trimmed, 1–80 characters), `email` (trimmed, lower-cased, ≤ 254, must match `^[^@\s]+@[^@\s]+\.[^@\s]+$`), `password` (string, ≥ 8 characters and ≤ 72 **bytes** UTF-8 — bcrypt's limit). Unknown fields rejected.
- **DB:** `INSERT INTO users`; unique index `users_email_unique` → `409`.
- **Errors:** 400 invalid fields · 409 e-mail exists · 429 rate limit.

```http
POST /api/auth/register
{"name":"Smoke Rider A","email":"smoke-55250af6-a@example.test","password":"<redacted>"}
```
`201` · `Set-Cookie: bg_session=<redacted>; Max-Age=7200; Path=/; Expires=Fri, 11 Dec 2026 21:34:30 GMT; HttpOnly; SameSite=Lax`
```json
{"user":{"id":"eccc4bd1-55b4-41e4-ad8b-760b5ab77b9c","email":"smoke-55250af6-a@example.test","name":"Smoke Rider A","createdAt":"2026-12-11T19:34:30.562Z"}}
```
Error — invalid input `400`:
```http
POST /api/auth/register
{"name":"","email":"not-an-email","password":"short"}
```
```json
{"error":{"code":"VALIDATION_FAILED","message":"Some fields are invalid.","fields":{"name":"Name is required.","email":"Enter a valid e-mail address.","password":"Password must be at least 8 characters."}},"requestId":"4327d437-16cc-4936-af0f-f9362c5b57f0"}
```
Error — same e-mail again `409`:
```json
{"error":{"code":"CONFLICT","message":"An account with this e-mail already exists.","fields":{"email":"Already registered."}},"requestId":"c0ec2d4e-9f6a-4c8b-9b16-3be603a65aad"}
```

### A2 `POST /api/auth/login` — sign in
- **Auth:** public (rate-limited). **Success:** `200`, sets `bg_session`.
- **Body:** `email` (as above), `password` (1–200 characters). Unknown fields rejected.
- **DB:** `SELECT * FROM users WHERE email = $1`; bcrypt compare (a dummy hash is compared when the e-mail is unknown, so timing and message are the same).
- **Errors:** 400 invalid body · 401 wrong e-mail **or** password (one message) · 429.

```http
POST /api/auth/login
{"email":"smoke-55250af6-a@example.test","password":"<redacted>"}
```
`200` · `Set-Cookie: bg_session=<redacted>; Max-Age=7200; Path=/; Expires=…; HttpOnly; SameSite=Lax`
```json
{"user":{"id":"eccc4bd1-55b4-41e4-ad8b-760b5ab77b9c","email":"smoke-55250af6-a@example.test","name":"Smoke Rider A","createdAt":"2026-12-11T19:34:30.562Z"}}
```
Error — wrong password `401`:
```json
{"error":{"code":"UNAUTHENTICATED","message":"Incorrect e-mail or password."},"requestId":"898782ef-4d0c-4be0-96de-6ae780e46abc"}
```

### A3 `POST /api/auth/logout` — sign out everywhere
- **Auth:** signed in. **Body:** none. **Success:** `204`, no body, and
  `Set-Cookie: bg_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax`.
- **DB:** `UPDATE users SET token_version = token_version + 1` — every token issued before is revoked.
- **Errors:** 401 if not signed in.

Effect, captured: the cookie A held **before** logout, sent again afterwards → `401`:
```json
{"error":{"code":"UNAUTHENTICATED","message":"Your session has ended. Please sign in again."},"requestId":"1bd13b19-310a-44cb-8cdc-bac126e81361"}
```

### A4 `GET /api/auth/me` — who am I
- **Auth:** public by design: signed-out is a normal answer (`200` with `user: null`) because the frontend calls this on every page load.
- **Body:** none. **DB:** token check + `SELECT * FROM users WHERE id = $1`.

Signed in `200`:
```json
{"user":{"id":"eccc4bd1-55b4-41e4-ad8b-760b5ab77b9c","email":"smoke-55250af6-a@example.test","name":"Smoke Rider A","createdAt":"2026-12-11T19:34:30.562Z"}}
```
No cookie (or invalid / revoked cookie) `200`:
```json
{"user":null}
```
Error case: this endpoint has no client-error response by design; an
unreachable database gives the generic `500` `{"error":{"code":"INTERNAL_ERROR","message":"Something went wrong on our side. Please try again."},"requestId":"…"}` (shape tested in `server/test/api.test.ts`, "an unexpected failure → generic 500").

---

## Motorcycles (garage) — `server/src/routes/motorcycles.ts`

Fields: `year` (integer, 1950 … current year + 1), `make` (trimmed, 2–40 chars),
`model` (trimmed, 1–60), `category` (one of `Naked, Sport, Touring, Adventure,
Cruiser, Scooter`), `engineCc` (integer 50–3000 or `null`, optional),
`isActive` (boolean, optional). Response object:
`{ id, year, make, model, category, engineCc, isActive, createdAt, updatedAt }`.
Business rules: the first bike becomes active automatically; at most one active
bike (setting one active clears the other in the same transaction); no
duplicate `(year, make, model)` per rider, case-insensitive (`409`); deleting
the active bike activates the oldest remaining one. A malformed id
(not a UUID) answers `404` (see "Known inconsistency" below).

### M1 `GET /api/motorcycles` — list
Signed in; no body. `200` (new account):
```json
{"motorcycles":[]}
```
After M3 the list holds the object shown under M3. Error — no cookie `401`:
```json
{"error":{"code":"UNAUTHENTICATED","message":"Sign in to continue."},"requestId":"2db45607-2803-46c9-9ff1-f4dfc19e9b2d"}
```

### M2 `GET /api/motorcycles/:id` — one bike
`200`:
```json
{"motorcycle":{"id":"86e16e1c-e9dd-4121-bd86-fc4aa9fa1f78","year":2024,"make":"Triumph","model":"Trident 660","category":"Naked","engineCc":660,"isActive":true,"createdAt":"2026-12-11T19:34:31.466Z","updatedAt":"2026-12-11T19:34:31.466Z"}}
```
Error — unknown id, **or another user's bike** (captured with user B asking for A's bike) `404`:
```json
{"error":{"code":"NOT_FOUND","message":"Motorcycle not found."},"requestId":"eb9e0205-abe6-40ef-a586-b730c3fe7468"}
```

### M3 `POST /api/motorcycles` — add
Body: `year`, `make`, `model`, `category` required; `engineCc`, `isActive` optional.
```http
POST /api/motorcycles
{"year":2024,"make":"Triumph","model":"Trident 660","category":"Naked","engineCc":660}
```
`201` (first bike → `isActive: true`):
```json
{"motorcycle":{"id":"86e16e1c-e9dd-4121-bd86-fc4aa9fa1f78","year":2024,"make":"Triumph","model":"Trident 660","category":"Naked","engineCc":660,"isActive":true,"createdAt":"2026-12-11T19:34:31.466Z","updatedAt":"2026-12-11T19:34:31.466Z"}}
```
Error — invalid `400` (`{"year":1800,"make":"Y","model":"","category":"Spaceship"}`):
```json
{"error":{"code":"VALIDATION_FAILED","message":"Some fields are invalid.","fields":{"year":"Year must be 1950 or later.","make":"Manufacturer looks too short.","model":"Model is required.","category":"Category must be one of: Naked, Sport, Touring, Adventure, Cruiser, Scooter."}},"requestId":"d38a5367-266f-4ac1-be3b-a5e99404b6a9"}
```
Error — duplicate `409` (`{"year":2024,"make":"triumph","model":"trident 660","category":"Naked"}`):
```json
{"error":{"code":"CONFLICT","message":"This motorcycle is already in your garage.","fields":{"model":"Already in your garage."}},"requestId":"1ada563a-1075-4582-867c-d88a174ecf61"}
```
Error — sent with `Origin: http://evil.example` `403`:
```json
{"error":{"code":"FORBIDDEN","message":"Requests from this origin are not allowed."},"requestId":"1d62e006-12d1-43f6-960a-103c1ede95e2"}
```

### M4 `PATCH /api/motorcycles/:id` — update
Body: any non-empty subset of the fields. `200` (`{"model":"Trident 660 Special"}`):
```json
{"motorcycle":{"id":"86e16e1c-e9dd-4121-bd86-fc4aa9fa1f78","year":2024,"make":"Triumph","model":"Trident 660 Special","category":"Naked","engineCc":660,"isActive":true,"createdAt":"2026-12-11T19:34:31.466Z","updatedAt":"2026-12-11T19:34:31.590Z"}}
```
Error — empty body `400`:
```json
{"error":{"code":"VALIDATION_FAILED","message":"Send at least one field to change."},"requestId":"cd4c5a6f-44cd-4e3c-a3e6-ec935d8cad2e"}
```
Other errors: 400 invalid values · 404 unknown/other user's bike · 409 duplicate.

### M5 `DELETE /api/motorcycles/:id` — remove
No body. Success `204` (no body). Error — already deleted, or another user's (captured both) `404`:
```json
{"error":{"code":"NOT_FOUND","message":"Motorcycle not found."},"requestId":"6cf0843f-987f-4e9f-aadb-eab0ff319b42"}
```

---

## Outfits — `server/src/routes/outfits.ts`, rules in `server/src/outfitRules.ts`

Body fields: `name` (trimmed, 1–60 characters; unique per user, case-insensitive),
`measurements` `{heightCm 120–220, chestCm 60–170, waistCm 50–170, hipCm 60–180}`
(whole cm), `items` (1–6 of `{slot, productSlug, colorName, size}`; `slot` ∈
`helmet, jacket, back, gloves, pants, boots`; at most one item per slot). Each
item is checked against the **shop catalog**: the product must exist, be worn
in that slot, come in that colour, and be stocked in that size (letter sizes,
or EU sizes for boots). The **server computes** `scores` with the same fit
engine as the browser (`src/features/fitting-room/fit.ts`); a client-sent score
is an unknown field → `400`.

### O1 `GET /api/outfits` — list (newest first)
`200`:
```json
{"outfits":[{"id":"09643184-9ad5-46c3-99da-171f45719b6f","name":"Smoke outfit","measurements":{"heightCm":180,"chestCm":100,"waistCm":86,"hipCm":98},"scores":{"fit":100,"look":83,"overall":93,"grade":"A"},"items":[{"slot":"jacket","productSlug":"agv-horizon-leather-jacket","colorName":"Navy","size":"M"},{"slot":"pants","productSlug":"agv-apex-riding-trouser","colorName":"Black/Red","size":"M"},{"slot":"boots","productSlug":"tcx-nomad-touring-boot","colorName":"Grey","size":"43"}],"createdAt":"2026-12-11T19:34:31.622Z","updatedAt":"2026-12-11T19:34:31.622Z"}]}
```
Error — no cookie `401`:
```json
{"error":{"code":"UNAUTHENTICATED","message":"Sign in to continue."},"requestId":"0682cb2a-c446-4710-98b0-7d0628018050"}
```

### O2 `GET /api/outfits/:id` — one outfit
`200`: `{"outfit": { …same object as in O1… }}`.
Error — **another user's outfit** (user B asking for A's) `404`:
```json
{"error":{"code":"NOT_FOUND","message":"Outfit not found."},"requestId":"08752f65-3aa6-4ac3-92fd-b8773a7a6d47"}
```
The same `404` body is returned for a random unknown UUID and for a malformed id (`/api/outfits/not-a-uuid`).

### O3 `POST /api/outfits` — save
```http
POST /api/outfits
{"name":"Smoke outfit","measurements":{"heightCm":180,"chestCm":100,"waistCm":86,"hipCm":98},
 "items":[{"slot":"jacket","productSlug":"agv-horizon-leather-jacket","colorName":"Navy","size":"M"},
          {"slot":"pants","productSlug":"agv-apex-riding-trouser","colorName":"Black/Red","size":"M"},
          {"slot":"boots","productSlug":"tcx-nomad-touring-boot","colorName":"Grey","size":"43"}]}
```
`201` (outfit + the server's per-piece assessment):
```json
{"outfit":{"id":"09643184-9ad5-46c3-99da-171f45719b6f","name":"Smoke outfit","measurements":{…},"scores":{"fit":100,"look":83,"overall":93,"grade":"A"},"items":[…],"createdAt":"2026-12-11T19:34:31.622Z","updatedAt":"2026-12-11T19:34:31.622Z"},
 "assessment":{"verdict":"Everything you are wearing is in your estimated size; you are missing gloves.",
   "pieces":[{"slot":"jacket","name":"AGV Meridian Leather jacket","verdict":"good","idealSize":"M","chosenSize":"M","delta":0,"note":"Jacket is in your estimated size."},
             {"slot":"pants","name":"AGV Streetmark Riding trouser","verdict":"good","idealSize":"M","chosenSize":"M","delta":0,"note":"Trousers are in your estimated size."},
             {"slot":"boots","name":"TCX Longmile Touring boot","verdict":"good","idealSize":"L","chosenSize":"L","delta":0,"note":"Boots are in your estimated size."}],
   "missing":["gloves"]}}
```
Errors (all captured):

| Case | Status | Body (`error` part) |
|---|---|---|
| Empty name `"   "` | 400 | `{"code":"VALIDATION_FAILED","message":"Some fields are invalid.","fields":{"name":"Name is required."}}` |
| Colour not sold (`"Hot Pink"`) | 400 | `{"code":"VALIDATION_FAILED","message":"Some outfit items are invalid.","fields":{"items.0.colorName":"\"AGV Meridian Leather jacket\" does not come in \"Hot Pink\"."}}` |
| Size not stocked (`"XXL"`) | 400 | `{… "fields":{"items.0.size":"\"AGV Meridian Leather jacket\" is not stocked in size \"XXL\" (available: XS, S, M, L)."}}` |
| Unknown product | 400 | `{… "fields":{"items.0.productSlug":"This product is not in the catalog."}}` |
| Client-supplied `scores` | 400 | `{"code":"VALIDATION_FAILED","message":"Some fields are invalid.","fields":{"_":"Unrecognized key: \"scores\""}}` |
| Same name, other case (`"smoke OUTFIT"`) | 409 | `{"code":"CONFLICT","message":"You already have an outfit with this name.","fields":{"name":"Name already used."}}` |
| No cookie | 401 | `{"code":"UNAUTHENTICATED","message":"Sign in to continue."}` |

### O4 `PATCH /api/outfits/:id` — edit
Body: non-empty subset of `name`, `measurements`, `items` (`items` replaces the
whole list). Scores are always recomputed. Example — change the jacket's
colour and size (`Navy/M` → `Black/S`) `200`; fit drops from 100 to 91:
```json
{"outfit":{"id":"09643184-9ad5-46c3-99da-171f45719b6f","name":"Smoke outfit","measurements":{"heightCm":180,"chestCm":100,"waistCm":86,"hipCm":98},"scores":{"fit":91,"look":83,"overall":88,"grade":"A"},"items":[{"slot":"jacket","productSlug":"agv-horizon-leather-jacket","colorName":"Black","size":"S"},{"slot":"pants",…},{"slot":"boots",…}],"createdAt":"2026-12-11T19:34:31.622Z","updatedAt":"2026-12-11T19:34:31.730Z"}}
```
Error — another user's outfit (B renaming A's) `404`:
```json
{"error":{"code":"NOT_FOUND","message":"Outfit not found."},"requestId":"c6b01568-3685-4c4b-872d-333cc2576555"}
```
Other errors: 400 (empty body: `"Send at least one field to change."`, or any item error as in O3) · 409 name taken.

### O5 `DELETE /api/outfits/:id` — delete
Success `204`, no body; its `outfit_items` rows are removed by `ON DELETE CASCADE`.
Error — already deleted `404`:
```json
{"error":{"code":"NOT_FOUND","message":"Outfit not found."},"requestId":"cd1bccb3-0f06-4ef8-8a6e-d4def71c9101"}
```

---

## Cart — `server/src/routes/cart.ts`, rules in `server/src/cartRules.ts`

One row per **variant** (`product + colour + size`) per user. **Prices are never
accepted from the client**: `unitPrice`, `lineTotal` and `subtotal` are computed
from the catalog on every response (currency EGP). Colour and size are
**required whenever the product offers them** and must be one of the product's
own values (exact match). Quantity: integer 1–99. Line object:
`{ id, productSlug, name, image, color, size, quantity, unitPrice, lineTotal, available }`.
Cart object: `{ items, subtotal, currency, itemCount }`.

### C1 `GET /api/cart` — read
`200` (empty): `{"items":[],"subtotal":0,"currency":"EGP","itemCount":0}`.
`200` (after C2, C3, C6 in the smoke run):
```json
{"items":[{"id":"ad74bfef-2b80-4331-97f3-6b3b56c8b71b","productSlug":"agv-horizon-leather-jacket","name":"AGV Meridian Leather jacket","image":"/products/apparel/agv-horizon-leather-jacket-006.webp","color":"Navy","size":"M","quantity":4,"unitPrice":30750,"lineTotal":123000,"available":true},
          {"id":"01482f62-…","productSlug":"tcx-nomad-touring-boot","name":"TCX Longmile Touring boot","color":"Grey","size":"43","quantity":1,"unitPrice":26499,"lineTotal":26499,"available":true,…},
          {"id":"06f7dcfd-…","productSlug":"agv-horizon-leather-jacket","color":"Black","size":"S","quantity":1,"unitPrice":30750,"lineTotal":30750,…},
          {"id":"44140398-…","productSlug":"agv-apex-riding-trouser","name":"AGV Streetmark Riding trouser","color":"Black/Red","size":"M","quantity":1,"unitPrice":15750,"lineTotal":15750,…}],
 "subtotal":195999,"currency":"EGP","itemCount":7}
```
Errors — no cookie `401` `{"error":{"code":"UNAUTHENTICATED","message":"Sign in to continue."},…}`;
forged cookie `bg_session=not-a-real-token` `401`:
```json
{"error":{"code":"UNAUTHENTICATED","message":"Your session has expired. Please sign in again."},"requestId":"d0a1dfba-1f53-4dc0-8e65-2ba1bd7d10d1"}
```

### C2 `POST /api/cart/items` — add a variant
Body: `productSlug` (required, must be a product the shop lists), `color`,
`size` (required if the product has them), `quantity` (optional, default 1).
New variant → `201`; same variant again → `200` and quantity is added (clamped at 99).
```http
POST /api/cart/items
{"productSlug":"agv-horizon-leather-jacket","color":"Navy","size":"M","quantity":2}
```
`201`:
```json
{"item":{"id":"ad74bfef-2b80-4331-97f3-6b3b56c8b71b","productSlug":"agv-horizon-leather-jacket","name":"AGV Meridian Leather jacket","image":"/products/apparel/agv-horizon-leather-jacket-006.webp","color":"Navy","size":"M","quantity":2,"unitPrice":30750,"lineTotal":61500,"available":true},
 "created":true,"cart":{"items":[…],"subtotal":61500,"currency":"EGP","itemCount":2}}
```
Same variant again (no quantity) `200`: `"quantity":3,"lineTotal":92250 … "created":false`.

Errors (all captured, `400 VALIDATION_FAILED`, message `"Some fields are invalid."`):

| Request | `fields` |
|---|---|
| `"quantity": -1` | `{"quantity":"Quantity must be at least 1."}` |
| `"productSlug": "no-such-product"` | `{"productSlug":"This product is not in the shop catalog."}` |
| `"color": "Hot Pink"` | `{"color":"\"AGV Meridian Leather jacket\" does not come in \"Hot Pink\" (available: Navy, Black)."}` |
| `"size": "XXL"` | `{"size":"\"AGV Meridian Leather jacket\" is not stocked in size \"XXL\" (available: XS, S, M, L)."}` |
| extra `"unitPrice": 1` | `{"_":"Unrecognized key: \"unitPrice\""}` |

### C3 `PATCH /api/cart/items/:id` — change a line
Body: non-empty subset of `quantity` (1–99), `color`, `size`. Changing colour/size
into a variant that is already a line **merges** the two (`"merged": true`).
`{"quantity":4}` → `200`:
```json
{"item":{"id":"ad74bfef-2b80-4331-97f3-6b3b56c8b71b",…,"quantity":4,"unitPrice":30750,"lineTotal":123000,"available":true},"merged":false,"cart":{"items":[…],"subtotal":123000,"currency":"EGP","itemCount":4}}
```
Errors (captured):

| Case | Status | `error` |
|---|---|---|
| `{"quantity":0}` | 400 | `{"code":"VALIDATION_FAILED","message":"Some fields are invalid.","fields":{"quantity":"Quantity must be at least 1."}}` |
| id `not-a-uuid` | 400 | `{"code":"VALIDATION_FAILED","message":"That is not a valid cart line id.","fields":{"id":"Must be a cart line id (UUID)."}}` |
| another user's line (B → A's) | 404 | `{"code":"NOT_FOUND","message":"Cart line not found."}` |

### C4 `DELETE /api/cart/items/:id` — remove a line
`204` no body. Again, or another user's line → `404`
`{"error":{"code":"NOT_FOUND","message":"Cart line not found."},"requestId":"962599b8-3089-4e92-878e-b5ecf7d5416e"}`. Malformed id → `400` as in C3.

### C5 `DELETE /api/cart` — empty my cart
`204` no body; only the caller's rows are deleted. Error: `401` without a session.

### C6 `POST /api/cart/outfit` — add a whole outfit
Body: **exactly one** of `items` (1–20 of `{productSlug, color?, size?}`) or
`outfitId` (UUID of one of **my** saved outfits). Every piece is validated
first; if any is invalid nothing is written (`400`). Otherwise all pieces are
inserted in **one transaction** with quantity 1; variants already in the cart
are **skipped** (not increased), so adding the same outfit twice changes
nothing. This is the endpoint the Fitting Room's "Add outfit" button calls
(`src/store.tsx`).
```http
POST /api/cart/outfit
{"outfitId":"09643184-9ad5-46c3-99da-171f45719b6f"}
```
`200`:
```json
{"added":[{"productSlug":"agv-horizon-leather-jacket","color":"Black","size":"S"},{"productSlug":"agv-apex-riding-trouser","color":"Black/Red","size":"M"},{"productSlug":"tcx-nomad-touring-boot","color":"Grey","size":"43"}],
 "skipped":[],
 "cart":{"items":[…4 lines…],"subtotal":195999,"currency":"EGP","itemCount":7}}
```
Errors (captured):

| Case | Status | `error` |
|---|---|---|
| One invalid piece (`size "XXXL"`) | 400 | `{"code":"VALIDATION_FAILED","message":"Some outfit items are invalid. Nothing was added.","fields":{"items.1.size":"\"AGV Streetmark Riding trouser\" is not stocked in size \"XXXL\" (available: XS, S, M, L, XL)."}}` |
| `{}` (neither) | 400 | `{"code":"VALIDATION_FAILED","message":"Send either \"items\" or \"outfitId\" (exactly one)."}` |
| Another user's `outfitId` | 404 | `{"code":"NOT_FOUND","message":"Outfit not found."}` |
| Concurrent duplicate insert | 409 | `{"code":"CONFLICT","message":"The cart changed at the same time. Please try again."}` (from code, not captured) |

---

## Known inconsistency (documented, not changed)

A malformed (non-UUID) id answers **`404`** on `/api/motorcycles/:id` and
`/api/outfits/:id` (`idParam()` in `server/src/validation.ts`: "cannot match
anything") but **`400`** on `/api/cart/items/:id` (`lineId()` in
`server/src/routes/cart.ts`). Both behaviours are deliberate in the code and
covered by tests, but the API is not uniform on this point.

## How to execute these requests

- **Automated, zero-dependency:** `cd server && npm run smoke` (72 steps; output in
  [`evidence/api-smoke-output.txt`](evidence/api-smoke-output.txt)).
- **Postman:** import [`postman/BikErGang.postman_collection.json`](postman/BikErGang.postman_collection.json)
  and [`postman/BikErGang.postman_environment.json`](postman/BikErGang.postman_environment.json), then run the collection (see [README.md](README.md)).
- **VS Code REST Client:** `server/api.http` (not re-run in REST Client for this package — see grading-readiness.md).
