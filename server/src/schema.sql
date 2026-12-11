-- The BikErGang — database schema (PostgreSQL).
-- Idempotent: safe to run at every server start.
--
-- Entities and relationships
--   users        1 ──< motorcycles     (a rider's garage)
--   users        1 ──< outfits         (a saved Fitting Room outfit)
--   outfits      1 ──< outfit_items    (one catalog product per body slot)
--   users        1 ──< cart_items      (the rider's shopping cart, one row per product variant)
--
-- Integrity is enforced HERE, not only in application code: foreign keys with
-- ON DELETE CASCADE, CHECK constraints on every bounded field, and unique
-- indexes for the business rules (one account per e-mail, no duplicate bikes,
-- one active bike per rider, unique outfit names per rider, one item per slot).

CREATE TABLE IF NOT EXISTS users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email          TEXT        NOT NULL,
  name           TEXT        NOT NULL,
  password_hash  TEXT        NOT NULL,              -- bcrypt hash, never the password
  token_version  INTEGER     NOT NULL DEFAULT 0,    -- bumped on logout: revokes issued JWTs
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT users_email_shape     CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND char_length(email) <= 254),
  CONSTRAINT users_name_length     CHECK (char_length(btrim(name)) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email);

CREATE TABLE IF NOT EXISTS motorcycles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  year        INTEGER     NOT NULL,
  make        TEXT        NOT NULL,
  model       TEXT        NOT NULL,
  category    TEXT        NOT NULL,
  engine_cc   INTEGER,                              -- optional
  is_active   BOOLEAN     NOT NULL DEFAULT FALSE,   -- the bike used for compatibility
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT motorcycles_year     CHECK (year BETWEEN 1950 AND 2100),
  CONSTRAINT motorcycles_make     CHECK (char_length(btrim(make)) BETWEEN 2 AND 40),
  CONSTRAINT motorcycles_model    CHECK (char_length(btrim(model)) BETWEEN 1 AND 60),
  CONSTRAINT motorcycles_category CHECK (category IN ('Naked', 'Sport', 'Touring', 'Adventure', 'Cruiser', 'Scooter')),
  CONSTRAINT motorcycles_engine   CHECK (engine_cc IS NULL OR engine_cc BETWEEN 50 AND 3000)
);
CREATE INDEX IF NOT EXISTS motorcycles_user ON motorcycles (user_id, created_at);
-- A rider cannot add the same bike twice…
CREATE UNIQUE INDEX IF NOT EXISTS motorcycles_no_duplicates
  ON motorcycles (user_id, year, lower(make), lower(model));
-- …and has at most ONE active bike.
CREATE UNIQUE INDEX IF NOT EXISTS motorcycles_one_active
  ON motorcycles (user_id) WHERE is_active;

CREATE TABLE IF NOT EXISTS outfits (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name           TEXT        NOT NULL,
  -- The body measurements the outfit was scored against (cm).
  height_cm      INTEGER     NOT NULL,
  chest_cm       INTEGER     NOT NULL,
  waist_cm       INTEGER     NOT NULL,
  hip_cm         INTEGER     NOT NULL,
  -- Scores are computed BY THE SERVER from the items + measurements.
  fit_score      INTEGER     NOT NULL,
  look_score     INTEGER     NOT NULL,
  overall_score  INTEGER     NOT NULL,
  grade          TEXT        NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outfits_name     CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT outfits_height   CHECK (height_cm BETWEEN 120 AND 220),
  CONSTRAINT outfits_chest    CHECK (chest_cm  BETWEEN 60 AND 170),
  CONSTRAINT outfits_waist    CHECK (waist_cm  BETWEEN 50 AND 170),
  CONSTRAINT outfits_hip      CHECK (hip_cm    BETWEEN 60 AND 180),
  CONSTRAINT outfits_scores   CHECK (fit_score BETWEEN 0 AND 100 AND look_score BETWEEN 0 AND 100 AND overall_score BETWEEN 0 AND 100),
  CONSTRAINT outfits_grade    CHECK (grade IN ('A', 'B', 'C', 'D', 'F'))
);
CREATE INDEX IF NOT EXISTS outfits_user ON outfits (user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS outfits_unique_name ON outfits (user_id, lower(name));

CREATE TABLE IF NOT EXISTS outfit_items (
  outfit_id     UUID NOT NULL REFERENCES outfits (id) ON DELETE CASCADE,
  slot          TEXT NOT NULL,
  product_slug  TEXT NOT NULL,     -- a product in the shop catalog (validated by the API)
  color_name    TEXT NOT NULL,
  size          TEXT NOT NULL,
  PRIMARY KEY (outfit_id, slot),   -- at most one item per body slot
  CONSTRAINT outfit_items_slot CHECK (slot IN ('helmet', 'jacket', 'back', 'gloves', 'pants', 'boots')),
  -- a letter size, or an EU shoe size (boots)
  CONSTRAINT outfit_items_size CHECK (size ~ '^(XS|S|M|L|XL|XXL|[3-5][0-9])$'),
  CONSTRAINT outfit_items_slug CHECK (char_length(product_slug) BETWEEN 1 AND 120)
);

-- Migration: boots are sold in EU sizes, so the size rule accepts a letter size
-- OR a two-digit EU size. A database created with the earlier letter-only rule
-- is brought up to date; an up-to-date one is left untouched (no lock, no scan).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'outfit_items_size'
       AND conrelid = 'outfit_items'::regclass
       AND pg_get_constraintdef(oid) NOT LIKE '%[3-5][0-9]%'
  ) THEN
    ALTER TABLE outfit_items DROP CONSTRAINT outfit_items_size;
    ALTER TABLE outfit_items ADD CONSTRAINT outfit_items_size CHECK (size ~ '^(XS|S|M|L|XL|XXL|[3-5][0-9])$');
  END IF;
END
$$;

-- The shopping cart. One row per product VARIANT (product + colour + size), so
-- adding the same variant again raises its quantity instead of adding a row.
-- Prices are NOT stored: the API computes them from the catalog on every read,
-- so a client can never choose its own price. '' means "no colour / no size"
-- (a product without that option); the API requires both whenever the product
-- offers them.
CREATE TABLE IF NOT EXISTS cart_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  product_slug  TEXT        NOT NULL,     -- a product in the shop catalog (validated by the API)
  color         TEXT        NOT NULL DEFAULT '',
  size          TEXT        NOT NULL DEFAULT '',
  quantity      INTEGER     NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cart_items_quantity CHECK (quantity BETWEEN 1 AND 99),
  CONSTRAINT cart_items_slug     CHECK (char_length(product_slug) BETWEEN 1 AND 120),
  CONSTRAINT cart_items_color    CHECK (char_length(color) <= 40),
  CONSTRAINT cart_items_size     CHECK (char_length(size) <= 8),
  -- one line per variant per rider (also serves as the per-user index)
  CONSTRAINT cart_items_variant  UNIQUE (user_id, product_slug, color, size)
);
