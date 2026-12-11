# The BikErGang — React Router Storefront + Express API

> **Milestone 2 adds a backend.** A Node.js + Express + PostgreSQL API lives in
> [`server/`](server/) with accounts (JWT), a garage and saved Fitting Room
> outfits; the frontend is connected to it. See **[server/README.md](server/README.md)**
> for setup, the database schema, the endpoint table, the executable API
> collection and the tests, and
> [docs/milestone-2/phase4-advanced-feature-report.md](docs/milestone-2/phase4-advanced-feature-report.md)
> for the advanced-feature report.
>
> ```bash
> # terminal 1 — API (http://localhost:4000)
> cd server && npm install && npm run init-env && npm run seed && npm start
> # terminal 2 — frontend (http://localhost:5173)
> pnpm install && pnpm dev
> ```
>
> The sections below describe the Milestone 1 frontend. Where they say the app
> has no backend or accounts, that was true for Milestone 1: the catalog, cart
> and wishlist are still local, while the **garage and saved outfits now live on
> the rider's account**.

# Milestone 1 — React Router Storefront

A responsive motorcycle-gear storefront single-page application built with **React** and
**React Router**, styled with **Tailwind CSS**. It covers the main customer journeys — browse,
filter/search, product detail, cart, wishlist, a saved garage, contact, and a **Virtual Fitting
Room** — with controlled forms, validation, and visible loading / empty / success / error states.

> **Runs with no backend, no accounts, and no secrets.** No environment variables are required.
> The catalog (`src/data/products.json`, 318 products with local images in `public/products/`) is a
> **clearly-labelled local snapshot** bundled with the app. Cart and wishlist state
> is kept in the browser via `localStorage`. This is the local data Milestone 1 permits; server
> integration, auth, AI and payments are a Milestone 2 concern. Full inventory:
> [`docs/milestone-1/4-mock-data.md`](docs/milestone-1/4-mock-data.md).

## Advanced feature — Virtual Fitting Room (`/fitting-room`)

Build a measurement-driven **3D rider avatar** (a CC0 rigged human with chest/waist/hip morph
targets, a natural pose, subtle breathing idle, and selectable poses) and **try catalog gear on
it** — helmet, jacket, trousers, boots, gloves — with a live fit/look "Outfit Score". It runs
**entirely on-device**: measurements and pose are read in the browser (MediaPipe); no photo is ever
uploaded. The avatar is a proportional stand-in, not a biometric likeness.

## Tech stack (pinned versions)

| Technology | Version |
|---|---|
| React / React DOM | 19.2 |
| React Router (`react-router-dom`) | 7.9 |
| Tailwind CSS (`tailwindcss` + `@tailwindcss/vite`) | 4.1 |
| TypeScript | 5.7 |
| Vite | 7.1 |
| `@vitejs/plugin-react` | 5.0 |
| Three.js + React-Three-Fiber + drei + postprocessing (Fitting Room) | 0.180 / 9.x / 10.x / 3.2 |
| `@mediapipe/tasks-vision` (on-device pose) | 0.10 |

Exact installed versions are locked in `pnpm-lock.yaml`; declared ranges are in `package.json`.

## Install and run

Requirements: Node.js (LTS) and a package manager (`pnpm` recommended, or `npm`).
**No `.env`, no API keys, no accounts needed.**

```bash
pnpm install     # or: npm install
pnpm dev         # or: npm run dev   → http://localhost:5173
```

Other scripts:

```bash
pnpm build       # type-check (tsc --noEmit) + production build to dist/
pnpm preview     # serve the production build locally
```

> `pnpm-workspace.yaml` only authorizes esbuild's prebuilt binary (used by Vite) to run its install
> script under pnpm — it is required for a clean install, not a multi-package workspace.

## Core user journeys

1. **Discover & shop** — browse, search, and filter by category / brand / riding style / price /
   rating, then sort (`/`, `/shop`).
2. **Product detail** — pick a size, change quantity, add to cart, handle not-found (`/product/:slug`).
3. **Cart & checkout** — adjust quantities, remove items, empty state, mock order confirmation (`/cart`).
4. **Wishlist** — save and remove products, empty state (`/wishlist`).
5. **Garage** — validated controlled form to add, edit and remove motorcycles, saved to the rider's account through the API (`/garage`; Milestone 2).
6. **Contact** — validated controlled form with success / error (`/contact`).
7. **Virtual Fitting Room** — 3D avatar + try-on + outfit score (`/fitting-room`).
8. **Error handling** — 404 view and a router error boundary.

## Routes (React Router)

Routing is defined in `src/App.tsx` via `createBrowserRouter`. All views share a common
layout (persistent navbar + footer) through a nested `<Outlet>`.

| Path | View | Purpose |
|---|---|---|
| `/` | `Home` | Hero + featured products |
| `/shop` | `Shop` | Catalog: search, filters, sort, loading/empty states |
| `/fitting-room` | `FittingRoom` | **Virtual try-on**: 3D avatar, measurements, gear, outfit score |
| `/product/:slug` | `ProductDetail` | Product page: size selector, add-to-cart success, not-found state |
| `/cart` | `Cart` | Cart lines, quantity controls, empty state, mock checkout success |
| `/garage` | `Garage` | **Validated controlled form** to add, edit and remove motorcycles (saved to the account via the API) |
| `/account` | `Account` | Sign in, create an account, sign out (Milestone 2) |
| `/outfits` | `Outfits` | Saved Fitting Room outfits: rename, change a size, delete (Milestone 2) |
| `/wishlist` | `Wishlist` | Saved products, empty state |
| `/contact` | `Contact` | **Validated controlled contact form** with success/error |
| `*` | `NotFound` | 404 state |
| (thrown errors) | `RouteError` | Router `errorElement` boundary |

## Project structure

```
src/
  App.tsx                 # router (createBrowserRouter) + route table
  main.tsx                # app entry
  store.tsx               # cart / wishlist state (Context + localStorage)
  auth.tsx                # signed-in user (Context; session is an httpOnly cookie)
  lib/api.ts              # client for the Express API in server/
  routes/                 # one component per route (Home, Shop, ProductDetail, Cart, …, FittingRoom)
  components/             # shared UI: Layout, Navbar, ProductCard, Field, EmptyState, Spinner, Stars
                          #   AvatarModel.tsx — the 3D fitting-room renderer
  data/
    products.json         # 318-product local catalog snapshot
    catalog.ts            # typed catalog access + filtering/sorting
  features/fitting-room/  # fitting-room domain logic (sizing, appearance, wardrobe)
  lib/                    # small helpers
public/
  products/               # catalog images
  models/                 # 3D assets: avatar.glb + per-product gear GLBs
  hdri/                   # studio lighting (CC0)
  images/                 # hero / placeholder art
docs/milestone-1/         # proposal, business-model canvas, scope, mock-data, combined PDF
screenshots/milestone1/   # 20 journey/state screenshots + contact sheet
```

## Components (responsibilities & reuse)

Shared, reused building blocks in `src/components/`:

- **`Layout`** — app shell: skip-link, `Navbar`, `<Outlet>`, footer, scroll restoration.
- **`Navbar`** — persistent navigation with active-link styling, cart badge, responsive hamburger menu.
- **`ProductCard`** — product tile (image, price, rating, add-to-cart, wishlist); reused on Home, Shop, Wishlist.
- **`Field` (`TextField` / `SelectField`)** — reusable labelled input with error messaging and ARIA wiring; reused by the Garage and Contact forms.
- **`Stars`** — accessible rating display.
- **`EmptyState`** — empty/error block with optional CTA; reused across Shop, Cart, Wishlist, ProductDetail, NotFound.
- **`Spinner`** — accessible loading indicator.
- **`AvatarModel`** — the Fitting Room's 3D renderer (rigged avatar, morph targets, gear attachment, poses).

Shared cart and wishlist state lives in `src/store.tsx` (React Context + `localStorage`). The garage and saved outfits are loaded from the API; the signed-in user is in `src/auth.tsx`.
Catalog data and filtering logic are in `src/data/catalog.ts`.

## Forms, validation & states

- **Garage** (`/garage`) and **Contact** (`/contact`) use **controlled React state** with
  client-side validation (required fields, numeric year range, email format, min length).
- **Error feedback**: a form-level `role="alert"` summary plus per-field messages, red borders,
  and `aria-invalid` / `aria-describedby`.
- **Success feedback**: `role="status"` confirmation messages (add-to-cart, add-motorcycle,
  message-sent, order-placed).
- **Loading** (`Spinner`), **empty** (`EmptyState`), **success**, and **error** states are all present.

## Accessibility & responsiveness

- Labelled inputs, semantic HTML (`header`/`main`/`nav`/`footer`/`fieldset`), a skip-to-content link,
  keyboard-operable controls, and visible focus outlines (`:focus-visible`).
- Tailwind responsive layouts verified at **375 px**, **768 px**, and **1440 px**.
- The Fitting Room respects `prefers-reduced-motion` (disables breathing/sway).

## Screenshots

A full set of 20 journey/state screenshots (plus a contact sheet) is in
[`screenshots/milestone1/`](screenshots/milestone1/) — see its
[`README.md`](screenshots/milestone1/README.md) for the index. `00-overview.png` is a single-image
overview of all of them.

## Data & privacy notes

- **No real personal data, no secrets, no network calls.** The app runs offline after install.
- `rating` / `reviewCount` in the catalog snapshot are sample values; there are no live reviews.
- Checkout is a **mock** confirmation — no payment integration, no order is stored or charged.
- Fitting Room assets are generated / CC0 (see
  [`docs/milestone-1/4-mock-data.md`](docs/milestone-1/4-mock-data.md)).
