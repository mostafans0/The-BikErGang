# The BikErGang — React Router Storefront + Express API

A full-stack motorcycle-gear storefront and **3D Virtual Fitting Room** built with **React**, **React Router**, **Tailwind CSS**, **Three.js**, and a **Node.js + Express + PostgreSQL** backend (`server/`).

In **Milestone 1**, the app ran purely in the browser against a bundled product catalog. **Milestone 2** adds a TypeScript Express API, an embedded/external PostgreSQL database, JWT `httpOnly` cookie authentication, persistent rider accounts (garage, saved Fitting Room outfits, and server-priced shopping cart), server-authoritative fit/look scoring, and an offline image-to-3D asset pipeline[cite: 3, 5, 6, 8, 13, 15].

See **[server/README.md](server/README.md)** for endpoint details and cart rules, **[api-reference.md](api-reference.md)** for live-captured request/response examples, and **[docs/milestone-2/phase4-advanced-feature-report.md](docs/milestone-2/phase4-advanced-feature-report.md)** for the advanced-feature and AI limitations report[cite: 11, 12, 16].

---

## Quick Start (Full Stack)

Requirements: **Node.js 20+** and `pnpm` (recommended) or `npm`. No separate PostgreSQL installation is required in development—when `DATABASE_URL` is omitted, the server spins up an embedded PostgreSQL instance in `server/.pgdata`[cite: 8, 10, 17].

```bash
# Terminal 1 — Express API (http://localhost:4000)
cd server
npm install
npm run init-env   # generates server/.env with random secrets
npm run seed       # creates demo accounts (uses DEMO_PASSWORD in server/.env)
npm start

# Terminal 2 — React + Vite Frontend (http://localhost:5173, proxies /api to :4000)
pnpm install       # or: npm install
pnpm dev           # or: npm run dev
```

Other useful scripts:

```bash
# Frontend (root)
pnpm build         # type-check + production build to dist/
pnpm preview       # serve production build locally
npx tsc -b --noEmit

# Backend (server/)
npm test           # runs 87 automated tests (62 API + 25 fit-engine) on a throw-away DB
npm run smoke      # runs 72 end-to-end HTTP smoke steps and cleans up
npm run typecheck  # TypeScript check for server/
```

> `pnpm-workspace.yaml` only authorizes esbuild's prebuilt binary (used by Vite) to run its install script under pnpm — it is required for a clean install, not a multi-package workspace.

---

## Core User Journeys

1. **Discover & shop** — browse, search, and filter by category / brand / riding style / price / rating, then sort (`/`, `/shop`).
2. **Product detail** — pick a size and colour, change quantity, add to cart, handle not-found (`/product/:slug`).
3. **Accounts & session persistence** — register, sign in, and sign out via `httpOnly` JWT cookies (`bg_session`); guest carts merge automatically into the account cart upon sign-in (`/account`).
4. **Cart & checkout** — guest `localStorage` cart or server-backed account cart with server-computed pricing (EGP), variant merging, and mock order confirmation (`/cart`).
5. **Wishlist** — save and remove products locally in the browser (`/wishlist`).
6. **Garage** — validated controlled form to list, add, edit, set active, and remove motorcycles, persisted to the rider's account via the API (`/garage`).
7. **Virtual Fitting Room** — build a measurement-driven 3D rider avatar (manual sliders or on-device MediaPipe pose estimation), try on catalog gear, view live deterministic Fit & Look scores, auto-style or build budget outfits, save outfits to your account, or add a full outfit to the cart in one transaction (`/fitting-room`).
8. **Saved Outfits** — list, rename, swap sizes (re-scored on the server), delete, or add saved outfits directly to the cart (`/outfits`).
9. **Contact & error handling** — validated controlled contact form (`/contact`), 404 view (`*`), and router error boundary[cite: 4, 5, 6, 7, 12, 13, 14].

---

## Advanced Feature — 3D Virtual Fitting Room (`/fitting-room`)

The Virtual Fitting Room combines client-side 3D rendering and pose estimation with a deterministic, server-authoritative fit-and-look engine shared between the browser and API:

- **3D Avatar & Gear Rendering**: Renders a CC0 rigged human avatar with chest/waist/hip morph targets, subtle breathing idle animation (`prefers-reduced-motion` aware), and selectable poses alongside per-product 3D gear GLBs (helmet, jacket, trousers, boots, gloves).
- **On-Device Body Estimation**: Uses MediaPipe Pose Landmarker in the browser to estimate rider measurements from a photo without uploading biometric imagery.
- **Deterministic Fit & Look Engine (`fit.ts` / `outfitRules.ts`)**:
  - Maps garments to body measurements (chest for jackets/protection, waist for trousers, height for helmets/gloves/boots, including EU boot size conversion).
  - Outputs per-piece verdicts (`tight`, `good`, `loose`), advice, a **Fit Score** (0–100), a **Look Score** (0–100 based on completeness and colour harmony), and an **Overall Score** (`60% fit + 40% look`, graded `A`–`F`).
  - Re-validated and re-scored on the server whenever an outfit is saved or updated (`POST / PATCH /api/outfits`); client-supplied scores are rejected.
- **Smart Styling & Budget Search**: Includes a weighted greedy styling assistant (respecting locked slots) and an exhaustive budget search under a hard EGP price cap.
- **Offline Asset Pipeline**: Custom scripts using Segment Anything (ViT-B), `rembg` (`u2net`), and TripoSR convert 2D catalog photos into 3D gear meshes with automated quality gates and photo projection[cite: 4, 5, 11, 12, 13, 14, 15, 16].

---

## Tech Stack

### Frontend (Pinned Versions)

| Technology | Version |
|---|---|
| React / React DOM | 19.2 |
| React Router (`react-router-dom`) | 7.9 |
| Tailwind CSS (`tailwindcss` + `@tailwindcss/vite`) | 4.1 |
| TypeScript | 5.7 |
| Vite | 7.1 |
| `@vitejs/plugin-react` | 5.0 |
| Three.js + React-Three-Fiber + drei + postprocessing | 0.180 / 9.x / 10.x / 3.2 |
| `@mediapipe/tasks-vision` (on-device pose) | 0.10 |

### Backend (`server/`)

| Technology | Role |
|---|---|
| Node.js (20+) & TypeScript | Runtime & strict static typing |
| Express | REST API (`http://localhost:4000`), CORS/CSRF protection, Helmet headers |
| PostgreSQL (`pg` + embedded dev DB) | Relational persistence (`users`, `motorcycles`, `outfits`, `outfit_items`, `cart_items`) |
| `zod` | Strict request-body schema validation (unknown fields rejected with `400`) |
| `jsonwebtoken` & `bcryptjs` | HS256 JWT in `httpOnly` `bg_session` cookie + 12-round password hashing[cite: 3, 5, 8, 9, 10, 11, 17] |

---

## Backend API & Database (`server/`)

The Express server exposes **21 endpoints** (1 health check, 4 auth endpoints, and 16 business endpoints across `/api/motorcycles`, `/api/outfits`, and `/api/cart`):

| Resource | Endpoints | Highlights |
|---|---|---|
| **Health** | `GET /api/health` | Liveness and database connectivity check |
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | `httpOnly` `SameSite=Lax` JWT cookie; `token_version` bumped on logout to revoke all active tokens; rate-limited (20 req / 15 min) |
| **Garage** | `GET`, `POST /api/motorcycles`; `GET`, `PATCH`, `DELETE /api/motorcycles/:id` | User-scoped bikes (`1950–2100`, category enum, optional `engine_cc`); enforces at most one active bike per rider |
| **Outfits** | `GET`, `POST /api/outfits`; `GET`, `PATCH`, `DELETE /api/outfits/:id` | Transactional creation/updates across `outfits` and `outfit_items` (up to 6 gear slots); server computes fit/look scores and grade |
| **Cart** | `GET`, `DELETE /api/cart`; `POST /api/cart/items`; `PATCH`, `DELETE /api/cart/items/:id`; `POST /api/cart/outfit` | Server-computed prices in EGP from `src/data/products.json`; atomic `UPSERT` and variant merging; transactional full-outfit add[cite: 3, 4, 5, 6, 7, 8, 9, 10] |

### Executable API Collections & Testing

- **Automated Test Suite**: `cd server && npm test` runs 87 tests across 17 suites against an isolated PostgreSQL instance.
- **Live Smoke Script**: `cd server && npm run smoke` executes a 72-step end-to-end flow and cleans up test records.
- **Postman Collection**: Import the collection and environment from `postman/` (`BikErGang local`) to run 66 requests with built-in status-code assertions.
- **REST Client**: Open `server/api.http` in VS Code to step through the API interactively[cite: 10, 12, 17].

---

## Routes (React Router)

Routing is defined in `src/App.tsx` via `createBrowserRouter`. All views share a common layout (persistent navbar + footer) through a nested `<Outlet>`.

| Path | View | Purpose |
|---|---|---|
| `/` | `Home` | Hero + featured products |
| `/shop` | `Shop` | Catalog: search, filters, sort, loading/empty states |
| `/fitting-room` | `FittingRoom` | **Virtual try-on**: 3D avatar, measurements, gear, outfit score, save & add-to-cart |
| `/product/:slug` | `ProductDetail` | Product page: size & colour selector, add-to-cart success, not-found state |
| `/cart` | `Cart` | Server-synced (or guest local) cart lines, quantity/variant controls, mock checkout |
| `/garage` | `Garage` | **Validated controlled form** to add, edit, activate, and remove motorcycles via API |
| `/account` | `Account` | Register, sign in, sign out (Milestone 2) |
| `/outfits` | `Outfits` | Saved Fitting Room outfits: rename, change size (re-scored), delete, add to cart (Milestone 2) |
| `/wishlist` | `Wishlist` | Saved products (browser `localStorage`), empty state |
| `/contact` | `Contact` | **Validated controlled contact form** with success/error |
| `*` | `NotFound` | 404 state |
| (thrown errors) | `RouteError` | Router `errorElement` boundary[cite: 5, 6, 7, 12] |

---

## Project Structure

```text
src/
  App.tsx                 # router (createBrowserRouter) + route table
  main.tsx                # app entry
  store.tsx               # cart / wishlist state (Context + localStorage + API sync)
  auth.tsx                # signed-in user (Context; session via httpOnly bg_session cookie)
  lib/api.ts              # typed client for the Express API in server/
  routes/                 # route views (Home, Shop, ProductDetail, Cart, Account, Outfits, Garage, FittingRoom, ...)
  components/             # shared UI: Layout, Navbar, ProductCard, Field, EmptyState, Spinner, Stars, AvatarModel
  data/
    products.json         # 318-product catalog snapshot (shared by frontend & server validation)
    catalog.ts            # typed catalog access + filtering/sorting
  features/fitting-room/  # fitting-room domain logic (sizing, fit/look scoring, styling, budget search, wardrobe)
server/
  src/                    # Express app, routes, zod schemas, auth middleware, DB pool, shared fit/cart rules
  src/schema.sql          # idempotent PostgreSQL DDL (5 tables + constraints)
  test/                   # automated API & fit-engine test suites
  api.http                # VS Code REST Client walk-through
  README.md               # backend setup, schema, endpoint table, cart rules
postman/                  # Postman collection (66 requests) & local environment
public/
  products/               # catalog images
  models/                 # 3D assets: avatar.glb + per-product gear GLBs
  hdri/                   # studio lighting (CC0)
  images/                 # hero / placeholder art
docs/
  milestone-1/            # proposal, business-model canvas, scope, mock-data, combined PDF
  milestone-2/            # phase 4 advanced-feature report, API reference, AI limitations evidence
screenshots/milestone1/   # 20 journey/state screenshots + contact sheet
```

---

## Components, State & Validation

- **Shared UI (`src/components/`)**: `Layout` (skip-link, `Navbar`, `<Outlet>`, footer, scroll restoration), `Navbar` (active-link styling, cart badge, responsive hamburger menu), `ProductCard`, `Field` (`TextField` / `SelectField` with ARIA wiring), `Stars`, `EmptyState`, `Spinner`, and `AvatarModel` (3D Fitting Room renderer).
- **State Management**:
  - `src/auth.tsx` manages the signed-in user session against `/api/auth/me`.
  - `src/store.tsx` manages wishlist items in `localStorage` and synchronizes cart state between `localStorage` (guests) and `/api/cart` (signed-in riders), merging guest items on login.
  - Garage motorcycles and saved outfits are fetched from and mutated through `/api/motorcycles` and `/api/outfits`.
- **Forms & Accessibility**:
  - Controlled React forms with client-side and server-side (`zod`) validation, `role="alert"` error summaries, `aria-invalid`/`aria-describedby` field messages, and `role="status"` confirmations.
  - Semantic HTML landmarks, skip-to-content link, `:focus-visible` outlines, `prefers-reduced-motion` support in the 3D scene, and responsive layouts verified at **375 px**, **768 px**, and **1440 px**[cite: 4, 7, 9].

---

## Data, Security & Known Limitations

- **Catalog & Checkout**: `src/data/products.json` is a 318-product snapshot shared between the frontend and API for price and variant validation. Checkout remains a mock confirmation with no payment processing.
- **Security Controls**: Passwords are hashed with `bcrypt` (12 rounds); all SQL queries use parameterized `$n` placeholders; responses set `Helmet` headers and `Cache-Control: no-store`; state-changing requests enforce `Origin` checks against the frontend origin.
- **Known Limitations**:
  - There is currently no self-service password-change or account-deletion endpoint.
  - Rate limiting is stored in memory; `Secure` cookies are enabled only in production.
  - Fitting Room size bands are rule-of-thumb approximations, photo-based pose estimation requires internet access to load MediaPipe assets, gloves share a single 3D model, and a subset of catalog items are excluded from 3D try-on[cite: 9, 10, 11, 18].
