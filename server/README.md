# The BikErGang API — Milestone 2, Phase 3 (Backend and Database)

A **Node.js + Express** REST API on **PostgreSQL** for The BikErGang storefront.
It gives riders an account, a **garage** (their motorcycles), **saved outfits**
from the Virtual Fitting Room and a persistent **shopping cart**, and the React
frontend in `../src` is connected to it for those workflows.

| Requirement | Where it is met |
|---|---|
| ≥ 4 business endpoints covering create / read / update / delete | 16 business endpoints over three resources: [Endpoints](#endpoints) |
| ≥ 2 database entities, documented, persistent | 5 tables: [Database](#database) |
| Authentication (JWT), hashed passwords, authorization | [Authentication](#authentication-token-expiry-and-logout) |
| React frontend connected to the backend | [Frontend integration](#frontend-integration) |
| Central error handling + request logging, server-side validation | [Errors, validation and logging](#errors-validation-and-logging) |
| API specification + executable collection / test instructions | [Endpoints](#endpoints), [`api.http`](api.http), [`npm test`](#automated-tests) |
| Secrets in env vars, `.env.example`, limited CORS | [Configuration](#configuration), [Security](#security-notes) |

---

## Quick start

Requirements: **Node.js 20 or newer**. No database install is needed: with no
`DATABASE_URL` set, the server starts its own **embedded PostgreSQL** (the
`embedded-postgres` package, PostgreSQL 19) and keeps its data in `server/.pgdata/`,
so records survive restarts.

```bash
cd server
npm install
npm run init-env     # creates .env with a random JWT secret (never overwrites one)
npm run seed         # optional: creates the two demo accounts
npm start            # API on http://localhost:4000
```

In a second terminal, from the project root, start the frontend:

```bash
pnpm install         # or: npm install
pnpm dev             # http://localhost:5173  (proxies /api to the API)
```

| Script | What it does |
|---|---|
| `npm start` | Run the API |
| `npm run dev` | Run the API and restart on file changes |
| `npm test` | Run the automated tests (API + fit engine) |
| `npm run seed` | Create / refresh the demo accounts and sample data |
| `npm run init-env` | Create `.env` from `.env.example` with generated secrets |
| `npm run typecheck` | Type-check the server |

To use a hosted PostgreSQL instead, set `DATABASE_URL` in `.env`. The schema in
[`src/schema.sql`](src/schema.sql) is applied automatically at startup.

## Project layout

```
server/
  src/
    index.ts            entry point: config → database → listen
    app.ts              Express app and middleware order
    config.ts           environment variables, validated at startup
    db.ts               connection pool, schema migration, embedded PostgreSQL
    schema.sql          tables, constraints, indexes
    errors.ts           AppError (one type for every expected failure)
    outfitRules.ts      catalog validation + server-side scoring of an outfit
    cartRules.ts        catalog validation + server-side pricing of cart lines
    seed.ts             demo accounts
    middleware/
      requestLogger.ts  one JSON log line per request
      errorHandler.ts   the single place errors become HTTP responses
      auth.ts           JWT cookie: issue, verify, revoke
    routes/
      auth.ts           register, login, logout, me
      motorcycles.ts    garage CRUD
      outfits.ts        saved-outfit CRUD
      cart.ts           shopping cart (lines, add outfit, clear)
  test/
    api.test.ts         end-to-end API tests on a real database
    fit-engine.test.ts  acceptance + edge-case tests for the fit engine
  api.http              executable API collection
  .env.example          every environment variable, with placeholders
```

## Configuration

All configuration comes from environment variables, validated at startup
([`src/config.ts`](src/config.ts)); the server refuses to start with a missing,
short or placeholder `JWT_SECRET`. `.env` is git-ignored. [`.env.example`](.env.example) lists
every variable with a placeholder:

| Variable | Purpose | Default |
|---|---|---|
| `NODE_ENV` | `development`, `test` or `production` | `development` |
| `PORT` | API port | `4000` |
| `JWT_SECRET` | Signs session tokens; at least 32 characters; the `.env.example` placeholder is refused | none (required) |
| `JWT_EXPIRES_MINUTES` | How long a login lasts | `120` |
| `FRONTEND_ORIGIN` | The one origin allowed by CORS | `http://localhost:5173` |
| `DATABASE_URL` | PostgreSQL connection string; empty = embedded | empty |
| `EMBEDDED_PG_PORT`, `EMBEDDED_PG_DIR`, `EMBEDDED_PG_PASSWORD` | Embedded PostgreSQL settings (it listens on 127.0.0.1 only) | `54329`, `.pgdata`, `local-dev-only` |
| `BCRYPT_ROUNDS` | Password-hash work factor | `12` |
| `DEMO_PASSWORD` | Password for the seeded demo accounts | none |

---

## Database

PostgreSQL. Five tables; the full definition is [`src/schema.sql`](src/schema.sql).

```
users 1 ──< motorcycles        a rider's garage
users 1 ──< outfits            a saved Fitting Room outfit
outfits 1 ──< outfit_items     one catalog product per body slot
users 1 ──< cart_items         the rider's cart, one row per product variant
```

Integrity is enforced **in the database**, not only in application code, so a
bug in the API cannot store an invalid row.

### `users`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key, generated (`gen_random_uuid()`) |
| `email` | text | Required. Unique. Stored lower-case (CHECK), must look like an e-mail, ≤ 254 characters |
| `name` | text | Required. 1–80 characters after trimming |
| `password_hash` | text | Required. A bcrypt hash; the password itself is never stored |
| `token_version` | integer | Required, default 0. Incremented on logout to revoke issued tokens |
| `created_at` | timestamptz | Required, default `now()` |

### `motorcycles`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key, generated |
| `user_id` | UUID | Required. Foreign key → `users.id`, `ON DELETE CASCADE` |
| `year` | integer | Required. 1950–2100 (the API also rejects years beyond next year) |
| `make` | text | Required. 2–40 characters |
| `model` | text | Required. 1–60 characters |
| `category` | text | Required. One of Naked, Sport, Touring, Adventure, Cruiser, Scooter |
| `engine_cc` | integer | Optional. 50–3000 |
| `is_active` | boolean | Required, default false. The bike used for compatibility |
| `created_at`, `updated_at` | timestamptz | Required |

Integrity rules:
- **No duplicates:** unique index on `(user_id, year, lower(make), lower(model))`.
- **One active bike per rider:** partial unique index on `(user_id) WHERE is_active`.
  The API switches the active bike inside a transaction.

### `outfits`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key, generated |
| `user_id` | UUID | Required. Foreign key → `users.id`, `ON DELETE CASCADE` |
| `name` | text | Required. 1–60 characters. Unique per rider, case-insensitive |
| `height_cm`, `chest_cm`, `waist_cm`, `hip_cm` | integer | Required. Ranges 120–220, 60–170, 50–170, 60–180 |
| `fit_score`, `look_score`, `overall_score` | integer | Required. 0–100. **Computed by the server** |
| `grade` | text | Required. One of A, B, C, D, F |
| `created_at`, `updated_at` | timestamptz | Required |

### `outfit_items`

| Column | Type | Rules |
|---|---|---|
| `outfit_id` | UUID | Required. Foreign key → `outfits.id`, `ON DELETE CASCADE` |
| `slot` | text | Required. One of helmet, jacket, back, gloves, pants, boots |
| `product_slug` | text | Required. A product in the shop catalog (checked by the API) |
| `color_name` | text | Required. A colourway that product comes in (checked by the API) |
| `size` | text | Required. A letter size (XS–XXL) or a two-digit EU shoe size |

Primary key `(outfit_id, slot)`: an outfit has **at most one item per slot**.

### `cart_items`

| Column | Type | Rules |
|---|---|---|
| `id` | UUID | Primary key, generated |
| `user_id` | UUID | Required. Foreign key → `users.id`, `ON DELETE CASCADE` (deleting an account deletes its cart) |
| `product_slug` | text | Required. 1–120 characters. A product in the shop catalog (checked by the API) |
| `color` | text | Required, default `''`. ≤ 40 characters. One of the product's colours (checked by the API); `''` only for a product with no colour options |
| `size` | text | Required, default `''`. ≤ 8 characters. One of the product's sizes (checked by the API); `''` only for a product with no sizes |
| `quantity` | integer | Required. CHECK 1–99 |
| `created_at`, `updated_at` | timestamptz | Required |

Integrity rules:
- **One line per variant:** `UNIQUE (user_id, product_slug, color, size)`. Adding
  the same variant again raises the quantity of the existing line instead.
- **No stored prices.** Unit price, line total and subtotal are computed by the
  API from the catalog on every response, so a client can never set a price.
- **Deletion:** removing a line deletes only that row; clearing the cart deletes
  the rider's rows; deleting a user cascades to their cart. Saved outfits and
  cart lines are independent: deleting an outfit never touches the cart.

The product catalog itself is a JSON snapshot (`../src/data/products.json`), not a
table. The API validates every outfit item against it: the product must exist,
be worn in the stated slot, and come in the stated colour and size. Cart lines
are checked against the same catalog (see [Cart](#cart)).

---

## Endpoints

Base URL `http://localhost:4000`. Requests and responses are JSON.
**Auth** = the request must carry the session cookie set by register or login.

### Business endpoints

| # | Method | Route | Purpose | Auth | Request body |
|---|---|---|---|---|---|
| 1 | GET | `/api/motorcycles` | List my motorcycles | Yes | none |
| 2 | GET | `/api/motorcycles/:id` | Get one of my motorcycles | Yes | none |
| 3 | POST | `/api/motorcycles` | **Create** a motorcycle | Yes | `year`, `make`, `model`, `category`, optional `engineCc`, `isActive` |
| 4 | PATCH | `/api/motorcycles/:id` | **Update** any of its fields | Yes | any subset of the fields above |
| 5 | DELETE | `/api/motorcycles/:id` | **Delete** it | Yes | none |
| 6 | GET | `/api/outfits` | List my saved outfits | Yes | none |
| 7 | GET | `/api/outfits/:id` | Get one saved outfit | Yes | none |
| 8 | POST | `/api/outfits` | **Create** an outfit (server validates and scores it) | Yes | `name`, `measurements`, `items[]` |
| 9 | PATCH | `/api/outfits/:id` | **Update**: rename, or replace items / measurements (re-scored) | Yes | any of `name`, `measurements`, `items[]` |
| 10 | DELETE | `/api/outfits/:id` | **Delete** it and its items | Yes | none |
| 11 | GET | `/api/cart` | My cart, priced by the server | Yes | none |
| 12 | POST | `/api/cart/items` | **Create** a line, or raise the quantity of the same variant | Yes | `productSlug`, `color`, `size`, optional `quantity` (1–99, default 1) |
| 13 | PATCH | `/api/cart/items/:id` | **Update** quantity and/or colour / size (merges into an existing variant) | Yes | any of `quantity`, `color`, `size` |
| 14 | DELETE | `/api/cart/items/:id` | **Delete** one line | Yes | none |
| 15 | POST | `/api/cart/outfit` | Add a whole outfit in one transaction | Yes | `items[]` of `{ productSlug, color, size }` **or** `outfitId` |
| 16 | DELETE | `/api/cart` | Empty my cart | Yes | none |

### Authentication endpoints (in addition to the above)

| Method | Route | Purpose | Auth | Request body |
|---|---|---|---|---|
| POST | `/api/auth/register` | Create an account and sign in | No | `name`, `email`, `password` (8+ characters) |
| POST | `/api/auth/login` | Sign in | No | `email`, `password` |
| POST | `/api/auth/logout` | Sign out and revoke the session | Yes | none |
| GET | `/api/auth/me` | The signed-in user, or `{ "user": null }` when signed out (always `200`) | Optional | none |
| GET | `/api/health` | Liveness check (also checks the database) | No | none |

### Status codes

| Code | Meaning here |
|---|---|
| 200 / 201 / 204 | OK / created / done with no body |
| 400 | Validation failed, malformed JSON, an empty update, or a malformed cart line id |
| 401 | Not signed in, or the session expired or was revoked |
| 403 | A state-changing request from an origin other than the frontend |
| 404 | No such record **for this user** (also returned for another user's record) |
| 409 | Conflict: e-mail already registered, duplicate motorcycle, duplicate outfit name, or two requests creating the same cart variant at the same instant (retry) |
| 413 | Request body too large (limit 32 KB) |
| 415 | Request body in an unsupported charset or encoding |
| 429 | Too many login / register attempts (20 per 15 minutes) |
| 500 | Unexpected error; generic message only |

### Error format

Every error has the same shape. `fields` appears for validation and conflict
errors and maps each bad field to a message the UI shows next to it.

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Some fields are invalid.",
    "fields": { "year": "Year must be 1950 or later." }
  },
  "requestId": "5f8b1510-49bb-4ce6-a11d-3f4311be1389"
}
```

### Examples

These are real responses from the running API (ids and timestamps shortened).

**Register — success `201`**

```http
POST /api/auth/register
{ "name": "Demo Rider", "email": "rider@example.test", "password": "…" }
```
```json
{ "user": { "id": "3a493b96-…", "email": "rider@example.test", "name": "Demo Rider", "createdAt": "2026-12-09T10:15:00.000Z" } }
```
Sets the cookie `bg_session=…; HttpOnly; SameSite=Lax; Path=/; Max-Age=7200`.

**Register — invalid `400`**

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some fields are invalid.",
    "fields": { "name": "Name is required.", "email": "Enter a valid e-mail address.", "password": "Password must be at least 8 characters." } },
  "requestId": "…" }
```

**Register — e-mail taken `409`**

```json
{ "error": { "code": "CONFLICT", "message": "An account with this e-mail already exists.", "fields": { "email": "Already registered." } }, "requestId": "…" }
```

**Login — wrong e-mail or password `401`** (the same answer for both)

```json
{ "error": { "code": "UNAUTHENTICATED", "message": "Incorrect e-mail or password." }, "requestId": "…" }
```

**Any protected route without a session `401`**

```json
{ "error": { "code": "UNAUTHENTICATED", "message": "Sign in to continue." }, "requestId": "…" }
```

**Create a motorcycle — success `201`**

```http
POST /api/motorcycles
{ "year": 2023, "make": "Yamaha", "model": "MT-07", "category": "Naked", "engineCc": 689 }
```
```json
{ "motorcycle": { "id": "a9c5fa8c-…", "year": 2023, "make": "Yamaha", "model": "MT-07", "category": "Naked",
    "engineCc": 689, "isActive": true, "createdAt": "…", "updatedAt": "…" } }
```

**Create a motorcycle — invalid `400`**

```http
POST /api/motorcycles
{ "year": 1800, "make": "Y", "model": "", "category": "Spaceship" }
```
```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some fields are invalid.",
    "fields": { "year": "Year must be 1950 or later.", "make": "Manufacturer looks too short.", "model": "Model is required.",
                "category": "Category must be one of: Naked, Sport, Touring, Adventure, Cruiser, Scooter." } },
  "requestId": "…" }
```

**Create a motorcycle — duplicate `409`**

```json
{ "error": { "code": "CONFLICT", "message": "This motorcycle is already in your garage.", "fields": { "model": "Already in your garage." } }, "requestId": "…" }
```

**Update a motorcycle — success `200`**

```http
PATCH /api/motorcycles/a9c5fa8c-…
{ "model": "MT-07 Pure" }
```
```json
{ "motorcycle": { "id": "a9c5fa8c-…", "year": 2023, "make": "Yamaha", "model": "MT-07 Pure", "category": "Naked", "engineCc": 689, "isActive": true, "createdAt": "…", "updatedAt": "…" } }
```

**Get a motorcycle that is not yours, or does not exist `404`**

```json
{ "error": { "code": "NOT_FOUND", "message": "Motorcycle not found." }, "requestId": "…" }
```

**Delete a motorcycle — success `204`**, no body.

**Create an outfit — success `201`** (the server computed the scores)

```http
POST /api/outfits
{ "name": "Weekend ride",
  "measurements": { "heightCm": 180, "chestCm": 100, "waistCm": 86, "hipCm": 98 },
  "items": [ { "slot": "jacket", "productSlug": "agv-horizon-leather-jacket", "colorName": "Navy", "size": "M" },
             { "slot": "boots",  "productSlug": "tcx-nomad-touring-boot", "colorName": "Grey", "size": "43" } ] }
```
```json
{ "outfit": { "id": "59957a11-…", "name": "Weekend ride",
    "measurements": { "heightCm": 180, "chestCm": 100, "waistCm": 86, "hipCm": 98 },
    "scores": { "fit": 100, "look": 68, "overall": 87, "grade": "A" },
    "items": [ { "slot": "jacket", "productSlug": "agv-horizon-leather-jacket", "colorName": "Navy", "size": "M" },
               { "slot": "boots", "productSlug": "tcx-nomad-touring-boot", "colorName": "Grey", "size": "43" } ],
    "createdAt": "…", "updatedAt": "…" },
  "assessment": { "verdict": "Everything you are wearing is in your estimated size; you are missing gloves, trousers.",
    "pieces": [ { "slot": "jacket", "name": "AGV Meridian Leather jacket", "verdict": "good", "idealSize": "M", "chosenSize": "M", "delta": 0, "note": "Jacket is in your estimated size." }, "…" ],
    "missing": ["gloves", "pants"] } }
```

**Create an outfit — item not in the catalog as described `400`**

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some outfit items are invalid.",
    "fields": { "items.0.size": "\"AGV Meridian Leather jacket\" is not stocked in size \"XXL\" (available: XS, S, M, L)." } },
  "requestId": "…" }
```

**Update an outfit — success `200`** (a jacket two sizes too small: the score drops)

```http
PATCH /api/outfits/59957a11-…
{ "items": [ { "slot": "jacket", "productSlug": "agv-horizon-leather-jacket", "colorName": "Navy", "size": "XS" } ] }
```
```json
{ "outfit": { "id": "59957a11-…", "name": "Weekend ride", "scores": { "fit": 42, "look": 55, "overall": 47, "grade": "D" }, "items": [ "…" ], "…": "…" } }
```

**Logout — success `204`**, no body; the cookie is cleared and the token revoked.

---

## Cart

A signed-in rider's cart is stored in PostgreSQL (`cart_items`), so it survives
sign-out, a server restart and a change of device. Guests keep a cart in the
browser's localStorage; it is merged into the account cart once at sign-in (see
[Frontend integration](#frontend-integration)).

**Rules (decisions):**

| Topic | Decision |
|---|---|
| Line identity | One line per **variant**: product + colour + size. |
| Validation | `productSlug` must be in the shop catalog; `color` must be one of the product's colours and `size` one of its sizes. Both are **required whenever the product offers them** (every product in the current catalog does); nothing is guessed or defaulted. Exact, case-sensitive match. `quantity` is an integer 1–99. Unknown fields (e.g. `unitPrice`) are rejected. |
| Prices | Computed by the server from the catalog (`unitPrice`, `lineTotal`, `subtotal`, currency `EGP`) on every response. Never accepted from a client. |
| Same variant added again | `200` (not `201`), and the quantity is **raised**, clamped at 99 (not refused), matching the guest cart in the browser. `created` in the body says which happened. |
| Changing colour/size | If the new variant is already a line, the two lines **merge** (quantities added, clamped at 99) and the moved line disappears; the response has `merged: true`. |
| Add outfit | All pieces are validated first; **one invalid piece → `400` and nothing is written**. Valid pieces are inserted in **one transaction**. A variant already in the cart (or repeated in the request) is **skipped, not increased**, so adding the same outfit twice changes nothing. Each new piece gets quantity 1. |
| Ownership | Every query is scoped to the signed-in user. Another rider's line (or saved outfit, for `outfitId`) answers **`404`, the same as a line that does not exist**, so ids of other carts cannot be probed. |
| Malformed id | A cart line id (or `outfitId`) that is not a UUID is a malformed request: **`400`**. (Motorcycle and outfit routes, written earlier, treat a malformed id as "not found", `404`.) |
| Concurrency | `POST /items` is one atomic `INSERT … ON CONFLICT DO UPDATE`. `PATCH` locks the line (`SELECT … FOR UPDATE`) in a transaction. A unique-key race is reported as `409` with a retry message, never a `500`. |

**Status codes:** `200` read / increased / updated / outfit added · `201` new line ·
`204` line deleted / cart cleared · `400` validation or malformed id · `401` no or
invalid session · `404` no such line (or not yours) · `409` concurrent-insert race ·
`500` unexpected (generic body).

### Cart examples

Shapes and values as produced by the automated tests (`test/api.test.ts`,
describe block "cart"); ids and request ids shortened.

**Read the cart — `200`**

```http
GET /api/cart
```
```json
{ "items": [ { "id": "522ba694-…", "productSlug": "agv-horizon-leather-jacket", "name": "AGV Meridian Leather jacket",
               "image": "/products/apparel/agv-horizon-leather-jacket-006.webp", "color": "Navy", "size": "M",
               "quantity": 2, "unitPrice": 30750, "lineTotal": 61500, "available": true } ],
  "subtotal": 61500, "currency": "EGP", "itemCount": 2 }
```

**Add a line — new variant `201`, same variant again `200`**

```http
POST /api/cart/items
{ "productSlug": "agv-horizon-leather-jacket", "color": "Navy", "size": "M", "quantity": 2 }
```
```json
{ "item": { "id": "522ba694-…", "productSlug": "agv-horizon-leather-jacket", "color": "Navy", "size": "M", "quantity": 2,
            "unitPrice": 30750, "lineTotal": 61500, "…": "…" },
  "created": true,
  "cart": { "items": [ "…" ], "subtotal": 61500, "currency": "EGP", "itemCount": 2 } }
```

**Add a line — invalid `400`** (a size the product is not sold in; a missing size gives `"Choose a size (available: XS, S, M, L)."`)

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some fields are invalid.",
    "fields": { "size": "\"AGV Meridian Leather jacket\" is not stocked in size \"XXL\" (available: XS, S, M, L)." } },
  "requestId": "…" }
```

**Add a line — bad quantity `400`** (`0`, `-1`, `1.5`, `"2"`, `100`)

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some fields are invalid.",
    "fields": { "quantity": "Quantity must be at least 1." } }, "requestId": "…" }
```

**Update a line — `200`** (quantity; or `{ "size": "L" }`, which merges if that variant is already a line)

```http
PATCH /api/cart/items/522ba694-…
{ "quantity": 5 }
```
```json
{ "item": { "id": "522ba694-…", "quantity": 5, "unitPrice": 30750, "lineTotal": 153750, "…": "…" },
  "merged": false, "cart": { "…": "…" } }
```

**Update / delete — malformed id `400`**

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "That is not a valid cart line id.",
    "fields": { "id": "Must be a cart line id (UUID)." } }, "requestId": "…" }
```

**Update / delete another rider's line, or one that does not exist — `404`**

```json
{ "error": { "code": "NOT_FOUND", "message": "Cart line not found." }, "requestId": "…" }
```

**Delete a line — `204`**, no body. **Clear the cart (`DELETE /api/cart`) — `204`**, no body.

**Add an outfit — `200`** (the jacket was already in the cart: skipped, quantity unchanged)

```http
POST /api/cart/outfit
{ "items": [ { "productSlug": "agv-horizon-leather-jacket", "color": "Black", "size": "S" },
             { "productSlug": "agv-apex-riding-trouser", "color": "Black/Red", "size": "M" } ] }
```
```json
{ "added":   [ { "productSlug": "agv-apex-riding-trouser", "color": "Black/Red", "size": "M" } ],
  "skipped": [ { "productSlug": "agv-horizon-leather-jacket", "color": "Black", "size": "S" } ],
  "cart": { "items": [ "…" ], "subtotal": 200250, "currency": "EGP", "itemCount": 7 } }
```

Or from a saved outfit: `{ "outfitId": "59957a11-…" }` (another rider's outfit → `404`).

**Add an outfit — one invalid piece `400`, nothing written**

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some outfit items are invalid. Nothing was added.",
    "fields": { "items.1.size": "\"AGV Streetmark Riding trouser\" is not stocked in size \"XXXL\" (available: XS, S, M, L, XL)." } },
  "requestId": "…" }
```

**Any cart route without a session, or with a forged / expired / revoked token — `401`**

```json
{ "error": { "code": "UNAUTHENTICATED", "message": "Sign in to continue." }, "requestId": "…" }
```

---

## Authentication, token expiry and logout

- **Passwords** are hashed with **bcrypt** (`bcryptjs`, work factor 12) before
  storage. Only the hash is stored. bcrypt reads at most 72 bytes, so longer
  passwords are rejected instead of being silently truncated.
- **Login** issues a **JWT** (HS256, signed with `JWT_SECRET`) containing the
  user id and the user's current `token_version`. It is delivered as a cookie:
  `HttpOnly` (page scripts cannot read it), `SameSite=Lax`, and `Secure` in
  production. The frontend never sees or stores the token.
- **Expiry:** the token and its cookie expire after `JWT_EXPIRES_MINUTES`
  (default 120 minutes). After that the API answers `401` and the frontend
  returns to the signed-out state. There is no refresh token: the user signs in
  again.
- **Logout** does two things. It increments the user's `token_version` in the
  database, which **revokes every token issued before it** on every device, and
  it clears the cookie. A copied cookie therefore stops working immediately,
  not when it would have expired. Every authenticated request checks the token's
  version against the database.
- **Authorization:** every motorcycle, outfit and cart query is scoped to the
  signed-in user (`… AND user_id = $n`). Another user's record is
  indistinguishable from one that does not exist: `404`.
- **Guessing:** login and register are limited to 20 requests per 15 minutes
  per client (the session check and logout are not limited). A wrong password and an unknown e-mail return the same message and
  take the same time.

## Errors, validation and logging

- **Validation** happens on the server for every request body, with
  [zod](https://zod.dev) schemas next to each route. Every body schema is strict:
  unknown fields are rejected (a client cannot send `userId` or its own
  `scores`). Text lengths are counted in characters, the same way the database
  counts them. The frontend also
  validates for instant feedback, but the server is the authority.
- **Central error handler** ([`middleware/errorHandler.ts`](src/middleware/errorHandler.ts)):
  routes throw; one handler decides the status and body. Unexpected errors are
  logged in full on the server with the request id, and the client receives a
  generic `500` with **no stack trace, SQL or internal detail**.
- **Request logging** ([`middleware/requestLogger.ts`](src/middleware/requestLogger.ts)):
  one JSON line per request:

  ```json
  {"level":"info","time":"2026-12-09T10:15:00.000Z","requestId":"5f8b1510-…","method":"POST","path":"/api/outfits","status":201,"ms":24,"userId":"3a493b96-…"}
  ```

  Bodies, cookies, authorization headers and query strings are **never**
  logged, so passwords and tokens cannot reach the logs. A test asserts this.
  Each response carries the same id in the `X-Request-Id` header.

## Security notes

- **Secrets** live only in environment variables. `.env` is git-ignored;
  `.env.example` has placeholders only. No credential is committed.
- **SQL:** every query uses parameters (`$1`, `$2` …) through `pg`. The one
  dynamic `UPDATE` builds its column list from a fixed map in the code, never
  from request input.
- **CORS** allows exactly one origin, `FRONTEND_ORIGIN`, with credentials. Set it
  to the deployed frontend URL in production; there is no wildcard.
- **CSRF:** the session cookie is `SameSite=Lax`, and the API **refuses any
  state-changing request (POST, PATCH, DELETE) whose `Origin` header is not
  `FRONTEND_ORIGIN`** (`403`). CORS on its own only stops another page reading a
  response; this check stops the request running. Requests with no `Origin`
  header come from non-browser clients (curl, the tests, the API collection),
  which have no ambient cookie to abuse.
- **Headers:** `helmet` sets standard security headers, and every response is
  `Cache-Control: no-store` with no ETag, so account data is never cached by a
  browser or proxy.
- **Limits:** bodies over 32 KB are rejected (`413`).

## Frontend integration

The React app talks to this API through one client, [`../src/lib/api.ts`](../src/lib/api.ts),
and one auth context, [`../src/auth.tsx`](../src/auth.tsx).

| Page | Route | What it does with the API |
|---|---|---|
| Account | `/account` | Register, sign in, sign out |
| Garage | `/garage` | List, add, **edit**, set active and remove motorcycles |
| Fitting Room | `/fitting-room` | "Save this outfit" stores the outfit on the account |
| My outfits | `/outfits` | List saved outfits; **rename**, **change a size** (re-scored by the server), delete; "Add outfit to cart" (`POST /api/cart/outfit`) |
| Cart (and every "Add to cart" button) | `/cart`, shop, product page, Fitting Room | Signed in: the cart **is** the server cart — loaded with `GET /api/cart`; add, quantity, colour/size, remove and clear call the cart endpoints; the subtotal and line totals shown are the server's |

**How the cart works in the browser** ([`../src/store.tsx`](../src/store.tsx)).
Guests keep the cart in localStorage (`bg.cart.v2`). For a signed-in rider every
change is shown at once and sent to the API in order; when the queue empties
the page adopts the cart the server returned, and if a request fails the server
cart is reloaded and a notice is shown. On sign-in the guest cart is merged
into the account **once** (each line is `POST`ed, so an existing variant's
quantity goes up) and then cleared. A guest line with no size or colour chosen
is **not** sent (the server would have to guess); it stays in this browser and
the Cart page lists it under "Not saved to your account yet", where picking the
missing size moves it into the account cart. On sign-out the page shows the
browser's guest cart again; the account cart stays on the server. Quick "Add"
on a shop card has no size picker, so for a signed-in rider it asks them to
choose a size on the product page. Trying an outfit on in the Fitting Room never
changes the cart.

In development Vite proxies `/api` to `http://localhost:4000`, so the browser
sees one origin.

**Deployment.** The session cookie is `SameSite=Lax`, so the frontend and the API
must be on the **same site**: either one origin with `/api` proxied to the API
(as in development), or two subdomains of one domain (for example
`app.example.com` and `api.example.com`, with `VITE_API_URL` set to the API and
`FRONTEND_ORIGIN` set to the frontend). On two unrelated domains the browser
would not send the cookie and every request after login would be `401`; that
setup is not supported.

## Automated tests

```bash
cd server
npm test
```

Runs 87 tests with Node's built-in test runner:

- [`test/api.test.ts`](test/api.test.ts): 62 end-to-end tests against a real
  Express app and a real (throw-away) PostgreSQL database. They cover the full
  CRUD workflow for all three resources (including 15 cart tests: pricing,
  variant merge, quantity and catalog validation, outfit-to-cart transaction
  with skip and all-or-nothing, ownership, 401s, database constraints), rejected invalid requests, unauthorized
  access, ownership between two accounts, token forgery and expiry, logout
  revocation, rate limiting, cross-origin (CSRF) refusal, concurrent updates, a forced
  unexpected error (generic 500, detail only in the server log),
  safe error bodies, safe logs, CORS, and **data surviving a full
  server and database restart**.
- [`test/fit-engine.test.ts`](test/fit-engine.test.ts): 25 acceptance and
  edge-case tests for the Fitting Room's fit engine (Phase 4).

The tests use their own database directory and accounts on the reserved `.test`
domain; they never touch the development database.

## Executable API collection

[`api.http`](api.http) walks the whole API in order. Open it in VS Code with the
*REST Client* extension and click **Send Request** on each block; cookies are
kept between requests. (It uses that extension's syntax for reading the demo
password from `.env` and for reusing ids from earlier responses.) It ends with the three cases the
live demonstration asks for.

## Live demonstration script

1. `npm run seed`, then `npm start` and `pnpm dev`.
2. **Successful workflow.** Sign in as `rider@example.test` (password:
   `DEMO_PASSWORD` in `server/.env`). Garage: add a motorcycle, edit it, reload
   the page (it is still there), set another one active, remove one. Fitting
   Room: build an avatar, save the outfit. My outfits: rename it, change a size
   and watch the score change.
3. **Rejected invalid request.** In the Garage, enter the year `1800`: the field
   error appears. Or send the "invalid motorcycle" block in `api.http`: `400`
   with per-field messages.
4. **Unauthorized access.** Sign out, then open `/garage`: the page asks you to
   sign in. Or send the "no session" block in `api.http`: `401`.
5. **Cart.** Signed in, add a product (with a size) from its page, add an
   outfit from My outfits, change a quantity in the cart; reload, or sign in
   on another browser: the same cart and the server's subtotal. Send the cart
   blocks in `api.http` for the `400` / `401` / `404` cases.
6. **Ownership.** Sign in as `second@example.test` and request the first
   account's motorcycle id (the last block in `api.http`): `404`.
7. **Persistence.** Stop the API (Ctrl+C), start it again, reload: the records
   (and the cart) are still there.

## Packaging the submission

The project folder is not a git repository, so `.gitignore` does not protect a
zip. **Leave these out of anything you hand in or share:**

- `server/.env` — the real JWT secret and demo password (hand in `.env.example`)
- `server/.pgdata/` — the local database files
- `node_modules/`, `server/node_modules/`, `dist/`

The marker runs `npm run init-env` to generate their own `.env`.

## Troubleshooting

- **"Could not listen on port 4000"**: another copy of the API is running. Stop
  it, or set `PORT` in `.env`.
- **The API cannot connect to its own database after you regenerate `.env`**:
  the embedded database's password is fixed when `server/.pgdata/` is first
  created. Either restore the old `EMBEDDED_PG_PASSWORD` or delete
  `server/.pgdata/` (this erases the local data; `npm run seed` recreates the
  demo accounts).
