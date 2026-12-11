# The BikErGang — Milestone 1 Submission

**Course:** CSCE450201 · **Phase 1:** Proposal, Business Model Canvas & Frontend · **Date:**
2026-11-19

## What's in this package
| # | Item | File / folder |
|---|---|---|
| 1 | **Proposal** (one page) | [`1-proposal.md`](1-proposal.md) |
| 2 | **Business Model Canvas** (9 blocks) | [`2-business-model-canvas.md`](2-business-model-canvas.md) |
| 3 | **Scope & team** | [`3-scope.md`](3-scope.md) |
| 4 | **Mock-data identification** | [`4-mock-data.md`](4-mock-data.md) |
| 5 | **Frontend source code** (runnable) | [`frontend/`](frontend/) |
| 6 | **Screenshots** (support only) | [`screenshots/`](screenshots/) |

> The screenshots **support** the submission; the runnable frontend in `frontend/` is the actual
> deliverable.

## Run the frontend
**Requirements:** Node.js (LTS) and a package manager (`pnpm` recommended, or `npm`).
**No environment variables, accounts, keys or backend are required** — the app runs fully locally.

```bash
cd frontend
pnpm install      # or: npm install
pnpm dev          # or: npm run dev   →  http://localhost:5173
```

Production build / preview:

```bash
pnpm build        # type-check (tsc --noEmit) + build to dist/
pnpm preview      # serve the production build
```

## User journeys to try (complete, end to end)
1. **Shop** `/shop` — search, filter (category / brand / style / price / rating), sort; watch the
   loading and empty states.
2. **Product** `/product/:slug` — pick a size, add to cart (success state).
3. **Cart** `/cart` — change quantities, remove, empty state, mock checkout success.
4. **Wishlist** `/wishlist` — save/remove, empty state.
5. **Garage** `/garage` — validated form to add a motorcycle (saved per browser).
6. **Contact** `/contact` — validated form with success/error.
7. **Virtual Fitting Room** `/fitting-room` *(advanced feature)* — a measurement-driven 3D rider
   model; enter measurements, change pose, try gear on it.

## Test accounts
**None needed.** This frontend has no authentication; all state (cart, wishlist, garage) is saved in
the browser. There is nothing to sign into and no credentials to manage. Planned Milestone 2
auth/accounts are out of scope here.

## Mock / sample data
The catalogue (318 products) and all state are **local sample data / browser state**, with **no real
personal data and no secrets**. Full inventory in [`4-mock-data.md`](4-mock-data.md).

## Excluded from this package (per the rubric)
`node_modules/`, build caches (`dist/`), real personal data, and secrets/`.env` files. Dependency
manifest (`package.json`) and lockfile (`pnpm-lock.yaml`) **are** included so the install is
reproducible.

## Still to finalize before submitting
- Fill in **team names, student IDs and responsibilities** in [`3-scope.md`](3-scope.md).
