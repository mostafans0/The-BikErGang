# Database design and data handling (Milestone 2, Phase 3)

**DBMS:** PostgreSQL (a real server: `embedded-postgres` 19 beta in development,
or any PostgreSQL via `DATABASE_URL`). **Definition:**
[`server/src/schema.sql`](../../server/src/schema.sql) — everything below was
checked against that file on 11 December 2026. **Access layer:**
[`server/src/db.ts`](../../server/src/db.ts) (one `pg.Pool`, max 10 connections).

## 1. Entity–relationship diagram

```mermaid
erDiagram
    users ||--o{ motorcycles : "owns (garage)"
    users ||--o{ outfits : "saves"
    outfits ||--|{ outfit_items : "contains (1 per slot)"
    users ||--o{ cart_items : "has in cart"

    users {
        uuid id PK "gen_random_uuid()"
        text email UK "lower-case, e-mail shape, <=254"
        text name "1-80 chars"
        text password_hash "bcrypt hash"
        int token_version "default 0, bumped on logout"
        timestamptz created_at
    }
    motorcycles {
        uuid id PK
        uuid user_id FK "-> users.id ON DELETE CASCADE"
        int year "1950-2100"
        text make "2-40 chars"
        text model "1-60 chars"
        text category "Naked|Sport|Touring|Adventure|Cruiser|Scooter"
        int engine_cc "NULL or 50-3000"
        bool is_active "default false"
        timestamptz created_at
        timestamptz updated_at
    }
    outfits {
        uuid id PK
        uuid user_id FK "-> users.id ON DELETE CASCADE"
        text name "1-60, unique per user (case-insensitive)"
        int height_cm "120-220"
        int chest_cm "60-170"
        int waist_cm "50-170"
        int hip_cm "60-180"
        int fit_score "0-100, server-computed"
        int look_score "0-100, server-computed"
        int overall_score "0-100, server-computed"
        text grade "A|B|C|D|F"
        timestamptz created_at
        timestamptz updated_at
    }
    outfit_items {
        uuid outfit_id PK, FK "-> outfits.id ON DELETE CASCADE"
        text slot PK "helmet|jacket|back|gloves|pants|boots"
        text product_slug "1-120, catalog product"
        text color_name "catalog colourway"
        text size "XS..XXL or EU 30-59"
    }
    cart_items {
        uuid id PK
        uuid user_id FK "-> users.id ON DELETE CASCADE"
        text product_slug "1-120, catalog product"
        text color "default '', <=40"
        text size "default '', <=8"
        int quantity "1-99"
        timestamptz created_at
        timestamptz updated_at
    }
```

Ownership: `users` is the root. Every business row is owned by exactly one user
(directly through `user_id`, or for `outfit_items` through its outfit). The API
scopes **every** query with `user_id = $n` (see [security.md](security.md)).

The product catalogue is **not** a table: it is the JSON snapshot
`src/data/products.json`, loaded by `src/data/catalog.ts` and shared by the
frontend and the API. `outfit_items.product_slug` and `cart_items.product_slug`
are therefore validated by the API (`server/src/outfitRules.ts`,
`server/src/cartRules.ts`), not by a foreign key — a deliberate trade-off
documented here.

## 2. Tables

### 2.1 `users` — accounts
| Column | Type | Null? | Default | Constraint / notes |
|---|---|---|---|---|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | **PK** |
| `email` | TEXT | NOT NULL | – | **Unique** (`users_email_unique` index); CHECK `users_email_lowercase` (`email = lower(email)`); CHECK `users_email_shape` (regex `^[^@\s]+@[^@\s]+\.[^@\s]+$`, ≤ 254 chars) |
| `name` | TEXT | NOT NULL | – | CHECK `users_name_length`: 1–80 chars after `btrim` |
| `password_hash` | TEXT | NOT NULL | – | bcrypt hash only; the password is never stored |
| `token_version` | INTEGER | NOT NULL | 0 | Incremented by logout → revokes every issued JWT |
| `created_at` | TIMESTAMPTZ | NOT NULL | `now()` | |

Required: all columns (defaults fill `id`, `token_version`, `created_at`). Optional: none.

### 2.2 `motorcycles` — a rider's garage
| Column | Type | Null? | Default | Constraint / notes |
|---|---|---|---|---|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | **PK** |
| `user_id` | UUID | NOT NULL | – | **FK → `users(id)` ON DELETE CASCADE** |
| `year` | INTEGER | NOT NULL | – | CHECK 1950–2100 (API: ≤ current year + 1) |
| `make` | TEXT | NOT NULL | – | CHECK 2–40 chars (trimmed) |
| `model` | TEXT | NOT NULL | – | CHECK 1–60 chars (trimmed) |
| `category` | TEXT | NOT NULL | – | CHECK in (Naked, Sport, Touring, Adventure, Cruiser, Scooter) |
| `engine_cc` | INTEGER | **NULL allowed** | – | **Optional**; CHECK NULL or 50–3000 |
| `is_active` | BOOLEAN | NOT NULL | FALSE | The bike used for compatibility |
| `created_at`, `updated_at` | TIMESTAMPTZ | NOT NULL | `now()` | |

Indexes: `motorcycles_user (user_id, created_at)`; **unique**
`motorcycles_no_duplicates (user_id, year, lower(make), lower(model))` — no
duplicate bike per rider (case-insensitive) → API `409`; **partial unique**
`motorcycles_one_active (user_id) WHERE is_active` — at most one active bike.

### 2.3 `outfits` — saved Fitting Room outfits
| Column | Type | Null? | Constraint / notes |
|---|---|---|---|
| `id` | UUID | NOT NULL | **PK**, `gen_random_uuid()` |
| `user_id` | UUID | NOT NULL | **FK → `users(id)` ON DELETE CASCADE** |
| `name` | TEXT | NOT NULL | CHECK 1–60 chars; **unique** `outfits_unique_name (user_id, lower(name))` → API `409` |
| `height_cm` / `chest_cm` / `waist_cm` / `hip_cm` | INTEGER | NOT NULL | CHECKs 120–220 / 60–170 / 50–170 / 60–180 |
| `fit_score`, `look_score`, `overall_score` | INTEGER | NOT NULL | CHECK each 0–100. **Written only by the server** from `scoreOutfit()` |
| `grade` | TEXT | NOT NULL | CHECK in (A, B, C, D, F) |
| `created_at`, `updated_at` | TIMESTAMPTZ | NOT NULL | default `now()` |

Index: `outfits_user (user_id, created_at)`.

### 2.4 `outfit_items` — one product per body slot of an outfit
| Column | Type | Null? | Constraint / notes |
|---|---|---|---|
| `outfit_id` | UUID | NOT NULL | **FK → `outfits(id)` ON DELETE CASCADE**; part of PK |
| `slot` | TEXT | NOT NULL | Part of PK; CHECK in (helmet, jacket, back, gloves, pants, boots) |
| `product_slug` | TEXT | NOT NULL | CHECK 1–120 chars; catalog membership checked by the API |
| `color_name` | TEXT | NOT NULL | Colourway of that product (API) |
| `size` | TEXT | NOT NULL | CHECK `^(XS\|S\|M\|L\|XL\|XXL\|[3-5][0-9])$` (letter or EU shoe size) |

**Composite PK `(outfit_id, slot)`** = at most one item per slot. A guarded
`DO $$ … $$` block in `schema.sql` migrates databases created with the older
letter-only size CHECK.

### 2.5 `cart_items` — persistent cart, one row per variant
| Column | Type | Null? | Default | Constraint / notes |
|---|---|---|---|---|
| `id` | UUID | NOT NULL | `gen_random_uuid()` | **PK** |
| `user_id` | UUID | NOT NULL | – | **FK → `users(id)` ON DELETE CASCADE** |
| `product_slug` | TEXT | NOT NULL | – | CHECK 1–120 chars; must be a shop product (API) |
| `color` | TEXT | NOT NULL | `''` | CHECK ≤ 40; `''` = product has no colour option |
| `size` | TEXT | NOT NULL | `''` | CHECK ≤ 8; `''` = product has no sizes |
| `quantity` | INTEGER | NOT NULL | – | CHECK `cart_items_quantity` 1–99 |
| `created_at`, `updated_at` | TIMESTAMPTZ | NOT NULL | `now()` | |

**Unique** `cart_items_variant (user_id, product_slug, color, size)` — one line
per variant; also serves as the per-user index. **No price column**: prices are
computed from the catalogue on every read, so a client can never set one.

## 3. Relationships and delete behaviour

| Relationship | Cardinality | FK | ON DELETE |
|---|---|---|---|
| users → motorcycles | 1 : 0..n | `motorcycles.user_id` | CASCADE |
| users → outfits | 1 : 0..n | `outfits.user_id` | CASCADE |
| outfits → outfit_items | 1 : 1..6 (API requires ≥ 1 item) | `outfit_items.outfit_id` | CASCADE |
| users → cart_items | 1 : 0..n | `cart_items.user_id` | CASCADE |

Application-level delete rules (in the routes): deleting the **active**
motorcycle activates the oldest remaining one (same transaction); deleting an
outfit removes its items by cascade and **never touches the cart**; clearing the
cart deletes only the caller's rows. There is no "delete account" endpoint.

## 4. Data handling in the API

- **Parameterized SQL only** (`pool.query(text, [$1, $2…])`). The only
  interpolated SQL fragments are code constants (column lists, a `SET` list built
  from a fixed key→column map in `motorcycles.ts`) and `escapeIdentifier` for
  `CREATE DATABASE`.
- **Two validation layers.** zod schemas (strict) reject bad requests with
  field messages; the CHECK/UNIQUE constraints above reject anything that still
  slips through. A CHECK violation is mapped to `400` by the error handler;
  known unique violations to `409`.
- **Transactions** (`BEGIN … COMMIT/ROLLBACK` on one pooled client): outfit
  create/update (outfit + items), motorcycle create/update/delete (active-bike
  switch), cart line update (with `SELECT … FOR UPDATE` and merge), and
  `POST /api/cart/outfit` (all pieces or none).
- **Atomic upsert** for adding a cart line:
  `INSERT … ON CONFLICT (user_id, product_slug, color, size) DO UPDATE SET quantity = LEAST(99, …)`.
- **Server-computed values**: outfit scores (fit engine) and cart prices
  (catalogue) are never taken from the request.

## 5. How the schema is initialised

1. `npm start` → `server/src/index.ts` → `openDb(cfg)` in `server/src/db.ts`.
2. If `DATABASE_URL` is **empty** (the default in `.env.example`), the API starts
   its own PostgreSQL with `embedded-postgres`: data directory
   `server/.pgdata` (`EMBEDDED_PG_DIR`), port `54329` (`EMBEDDED_PG_PORT`),
   listening on 127.0.0.1, UTF-8. `initdb` runs only if `.pgdata/PG_VERSION` does
   not exist; the `bikergang` database is created if missing (checked on every start).
3. If `DATABASE_URL` is **set**, that PostgreSQL is used as-is (no embedded server).
4. In both cases `schema.sql` is executed at every start. It is idempotent
   (`CREATE TABLE IF NOT EXISTS`, `CREATE … INDEX IF NOT EXISTS`, guarded
   migration), so existing data is kept.
5. On Ctrl+C / SIGTERM the API closes the pool and stops the embedded server
   cleanly with `pg_ctl stop -m fast`.
6. Demo data: `cd server && npm run seed` creates `rider@example.test` (2 bikes,
   1 outfit) and `second@example.test` (1 bike). Their password is
   `DEMO_PASSWORD` from `server/.env` (never hard-coded, never printed).

Tests use a separate throw-away instance (`.pgdata-test`, port 54330), so
`npm test` never touches the development data.

## 6. Demonstrating persistence across restarts

Automated: `server/test/api.test.ts` → "records persist across a full server +
database restart" (creates records, closes the API **and** PostgreSQL, reopens
on the same data directory, reads them back — passes, see
[evidence/server-test-output.txt](evidence/server-test-output.txt)).

Recorded manual check (11 December 2026, by the project session, not re-run
for this document): signed in, the Fitting Room's "Add outfit" wrote 5 cart
rows; after stopping and restarting the API, `GET /api/cart` and
`GET /api/outfits` still returned the 5 cart rows and the saved outfit. See
[advanced-feature.md](advanced-feature.md) §6.

Live procedure (also in [demo-script.md](demo-script.md)):
1. Signed in as the demo rider, create something (outfit, cart line).
2. Show the rows: `cd server && npm run db:peek -- rider@example.test`
   (read-only; prints that account's rows from all five tables, never the
   password hash) — or `GET /api/outfits` / `GET /api/cart`.
3. Stop the API (Ctrl+C in its terminal; wait for exit), then `npm start` again.
4. Reload the page / repeat step 2: the same rows and ids are returned.
