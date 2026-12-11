# Scope — The BikErGang / MotoMatch AI (Milestone 1)

## Core user journeys (implemented in the Milestone 1 frontend)
Each journey is complete end to end, with controlled forms, validation, and visible
loading / empty / success / error states.

1. **Discover & shop** — browse the catalogue, search, filter by category / brand / riding style /
   price / rating, sort, and open a product. *(`/`, `/shop`)*
2. **Product detail** — view a product, pick a size, add to cart (with success state), handle a
   not-found slug. *(`/product/:slug`)*
3. **Cart & checkout** — review lines, change quantities, remove items, empty-cart state, and a
   mock checkout success. *(`/cart`)*
4. **Wishlist** — save and remove products, empty state. *(`/wishlist`)*
5. **Garage** — a **validated controlled form** to add the rider's motorcycles, saved per browser.
   *(`/garage`)*
6. **Contact** — a **validated controlled contact form** with success / error states. *(`/contact`)*
7. **Virtual Fitting Room (advanced feature)** — render a rigged 3D rider model, enter measurements
   that reshape it, and try catalogue gear on it with selectable poses. *(`/fitting-room`)*
8. **Error / 404 handling** — a 404 view and a router error boundary. *(`*`, thrown errors)*

## Planned (Milestone 2+)
Live database (catalogue, auth, cart, orders, reviews); the **deterministic recommendation /
compatibility / sizing engine**; the **Moto AI** assistant; **EGP checkout** via Paymob & Fawry
(test/staging); the full **Rider Twin + protection-coverage** experience the Fitting Room begins.

## Data entities (two or more)
Modelled in the frontend today (local snapshot + browser state), to become database tables in
Milestone 2:
- **Product** (+ variants: sizes, colours; specs: protection, fit, weather, compatibility, weight,
  warranty), **Brand**, **Category**
- **CartItem**, **WishlistItem**
- **Motorcycle** (the garage) — year, make, model, category, engine
- **RiderMeasurements** (fitting room)
The planned Milestone 2 schema additionally covers profiles/auth, orders/payments, reviews and
recommendation runs.

## Advanced feature
**The Virtual Fitting Room (Rider Twin).** A measurement-driven **3D rider model** (CC0 rigged human
with chest/waist/hip morph targets, natural pose, breathing idle, selectable poses, reduced-motion
aware) onto which catalogue gear is rendered. It is the first slice of the planned protection-
coverage "Rider Twin," and runs fully on-device.

## Team
> **TO COMPLETE — fill in names, student IDs and responsibilities before submission.**

| Name | Student ID | Initial responsibilities |
|---|---|---|
| `[Team member]` | `[student ID]` | `[e.g. architecture, frontend, data]` |
| `[Team member]` | `[student ID]` | `[e.g. UI/UX, catalogue]` |
| `[Team member]` | `[student ID]` | `[e.g. Fitting Room / 3D, QA]` |

*(Add or remove rows to match the team. If this is a solo project, state that explicitly.)*
