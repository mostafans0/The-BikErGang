# Business Model Canvas — The BikErGang / MotoMatch AI

Date: 2026-11-19. **Assumptions are labelled `[Assumption]`** and are not presented as established
facts. This is an academic project; the commercial model below is the *proposed* path to
sustainability, used to frame the design.

---

## 1. Value Proposition
*What problem do you solve, and why would users choose it?*
- **Explainable gear matching:** ranks helmets, jackets, gloves, trousers, boots and accessories by
  protection, fit, climate, budget, riding style and **bike compatibility** — and explains *why*.
- **See it before you buy:** a **Virtual Fitting Room (Rider Twin)** renders a measurement-driven 3D
  rider model and shows gear on it, reducing wrong-size returns `[Assumption: fit uncertainty is a
  leading return cause]`.
- **Local-first commerce:** native **EGP** pricing and planned **Paymob/Fawry** checkout.
Riders choose it because it answers "what should *I* buy, and how will it fit me?" — not just
"what's cheapest?".

## 2. Customer Segments
- **Primary users = paying customers:** motorcycle riders in Egypt — **commuters**, **delivery/
  courier riders** (high usage, safety-critical), and **weekend enthusiasts**.
- **Secondary (future):** gear **brands/retailers** who could pay for qualified placement
  `[Assumption]`. Not monetised in the academic scope.

## 3. Revenue Streams
- **Primary `[Assumption]`:** retail **margin on gear sales** through the storefront (EGP).
- **Secondary `[Assumption, future]`:** commission/affiliate on referred brand sales; optional
  featured-placement fees; aggregated, privacy-respecting demand insights for partners.
- **Academic model (actual now):** **non-commercial** — a course project; no real revenue, no real
  charges.

## 4. Cost Structure
- **Development:** student/team time (primary cost now); no paid salaries.
- **Hosting/infra (planned):** Vercel (app), Supabase (Postgres + Auth + Storage); low on free/hobby
  tiers, scales with traffic `[Assumption]`.
- **AI (planned):** language-model usage for the assistant and embeddings, billed per token.
- **Payments (future):** Paymob/Fawry gateway **transaction fees** on real sales.
- **Data/content:** catalogue curation, product imagery, CE/spec data upkeep.

## 5. Key Activities
- Build and maintain the **storefront** and the **deterministic recommendation / compatibility /
  sizing** logic and the **Fitting Room / Rider Twin** model.
- Integrate and safeguard the planned **Moto AI** assistant (tool-calling over the engines; never
  invents products/prices).
- Curate the **catalogue** (products, variants, protection specs, images).
- Operate commerce: cart, EGP checkout, orders, reviews (Milestone 2+).

## 6. Key Resources
- **Technology (Milestone 1 frontend):** React 19, React Router 7, TypeScript, Tailwind CSS 4,
  Vite 7; Three.js / React-Three-Fiber and MediaPipe for the Fitting Room.
- **Technology (planned backend):** Supabase (Postgres, Auth, RLS, pgvector), a language model for
  the assistant and embeddings.
- **Data:** the gear **catalogue** with protection specs, sizing and imagery; rider
  profiles/measurements.
- **People:** the project team (see [`3-scope.md`](3-scope.md)).
- **Infrastructure (planned):** Vercel hosting, Supabase project, payment-gateway accounts.

## 7. Key Partnerships
- **Supabase `[planned]`** — managed Postgres, Auth, RLS, vector search.
- **Language-model provider `[planned]`** — understanding for Moto AI and text embeddings.
- **Paymob & Fawry `[planned]`** — Egyptian payment acceptance (cards, wallets, cash-at-Fawry).
- **Vercel `[planned]`** — deployment/hosting and analytics.
- **Gear brands / suppliers `[Assumption, future]`** — catalogue, stock and fulfilment.
- **Delivery/logistics `[Assumption, future]`** — last-mile delivery in Egypt.

## 8. Customer Relationships
- **Acquire:** the public storefront, search, social, word-of-mouth in rider communities
  `[Assumption]`.
- **Support:** the planned **Moto AI** in-app assistant; **WhatsApp**/email contact.
- **Retain:** a persistent **rider profile / Rider Twin** and **garage** that make each visit more
  personalized; order history and reviews (Milestone 2+).

## 9. Channels
- **Primary:** responsive **web application** (mobile/tablet/desktop).
- **Assistant/support:** WhatsApp link; email.
- **Discovery `[Assumption]`:** search engines, social media, rider groups/forums, referrals.

---

### Canvas consistency check
Every block points to the same core bet: riders will choose — and keep using — a store that makes
**protection, fit and compatibility explainable and personal**, and lets them **see gear on a body
model**, delivered locally (EGP, Paymob/Fawry). Revenue (gear margin) and costs (AI, hosting,
gateway fees) are consistent with a personalized e-commerce product; the planned partnerships
(Supabase, a model provider, Paymob/Fawry, Vercel) directly enable the value proposition.
