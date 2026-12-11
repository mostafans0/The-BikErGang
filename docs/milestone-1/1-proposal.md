# The BikErGang — Project Proposal (One Page)

**Product:** The BikErGang (customer-facing storefront) · **System:** MotoMatch AI (intelligence
layer, planned) · **Course:** CSCE450201 · **Milestone 1:** Proposal, Business Model Canvas &
Frontend · **Date:** 2026-11-19

## The problem
Buying motorcycle gear online is high-stakes and poorly served. A rider has to get three things
right at once — **protection** (the correct CE-rated armour for the body), **fit** (sizing varies
wildly between brands), and **compatibility** (gear suited to their bike, climate and riding
style) — yet typical stores sort by price and popularity and leave every one of those judgements to
the buyer. The result is under-protected riders, high return rates from bad fit, and decision
paralysis. In the Egyptian market it is worse: prices are quoted in USD, local payment methods
(Paymob, Fawry) are rarely supported, and there is almost no guidance tailored to local conditions.

## Project goal
Build an AI-assisted e-commerce platform that recommends motorcycle gear **explainably** — matching
protection, fit, climate and bike compatibility to each rider — lets a rider **see how gear fits on
a body model before buying**, and operates natively in **EGP** with local payment support.

## Target users
Primary: **motorcycle riders in Egypt** — daily commuters, delivery/courier riders, and weekend
enthusiasts — who buy helmets, jackets, gloves, trousers, boots and protective accessories online.
The user and the paying customer are the **same rider** (see the Business Model Canvas). Secondary
beneficiaries: gear **brands/retailers** seeking qualified, intent-rich placement.

## Proposed solution
A responsive web storefront, delivered in milestones:
- A browsable, searchable **catalogue** of 318 real products with filtering by category, brand,
  riding style, price and rating, product detail pages, cart, wishlist, and a saved **garage** of
  the rider's motorcycles.
- A **Virtual Fitting Room** (the advanced feature) that renders a rigged, measurement-driven **3D
  rider model** and lets the rider try gear on it — the first slice of the planned "Rider Twin"
  body-model and protection-coverage experience.
- *(Planned, Milestone 2+):* a **deterministic, explainable recommendation / compatibility / sizing
  engine**; a **Moto AI** assistant that calls those engines as tools and never fabricates the
  ranking; real catalogue, auth, orders and reviews on a live database; and **EGP checkout** via
  Paymob and Fawry (test/staging).

## What Milestone 1 delivers (this package)
A **runnable React + React Router single-page frontend** covering the core customer journeys end to
end — browse → filter/search → product detail → cart → checkout (mock) → wishlist → garage →
contact — plus the **Virtual Fitting Room** advanced feature. It runs **entirely locally with no
backend and no secrets**: the catalogue is a clearly-labelled local snapshot (see
[`4-mock-data.md`](4-mock-data.md)). Server integration, auth, AI and payments are Milestone 2+.

## Competitive advantage (vs an existing alternative)
**Compared with a general marketplace such as Jumia / Amazon.eg (or an international specialist like
RevZilla):** those sell gear as undifferentiated listings sorted by price/popularity, with no fit,
no compatibility, no protection reasoning, and — locally — no EGP-native, Paymob/Fawry experience.
The BikErGang's advantage is **explainable, safety-first personalization**: it tells you *why* an
item fits you, what it protects, and whether it suits your bike and climate — organized around rider
readiness rather than price — and lets you **see the gear on a body model before buying**. No
mainstream gear store offers the fitting-room / rider-twin capability.

## Honesty note (assumptions)
This is an academic project. Any market, pricing and demand figures are **stated assumptions**, not
validated facts; a controlled user study is the planned mechanism for testing the personalization
claim. The Milestone 1 frontend uses **local sample data** (clearly labelled); planned payments will
run in **test/staging** mode with no real charges.
