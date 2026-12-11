# Phase 4 — Advanced Feature and Evidence

**Feature:** 3D Virtual Fitting Room with a deterministic fit-and-look engine
**Project:** The BikErGang
**Status of this document:** sections 1–4, 6 and 7 complete (updated 11 December
2026, evening). **Section 5 (student contribution) must be written by the
students** — the brief says not to invent it. Detailed technical material:
[advanced-feature.md](advanced-feature.md); AI-limitation cases:
[ai-limitations-evidence.md](ai-limitations-evidence.md); all evidence:
[README.md](README.md).

---

## 1. The feature and why it goes beyond CRUD

**User problem.** Motorcycle gear is bought online without trying it on. Each
garment sizes from a different measurement (jacket — chest, trousers — waist,
boots — EU shoe size), so riders order the wrong size and return it, or ride in
gear that fits badly and protects less; nor can they see a whole outfit together.

**What the feature does.** The rider gives a photo (pose landmarks estimated
on the device) or height and build. A rigged 3D avatar is morphed to those
measurements and dressed in **real catalogue products** — helmets, jackets,
trousers and boots each have their own 3D model generated from the product
photo, with the photo projected onto it; gloves use one generic model. The
shop lists exactly what the room can render (`src/data/curated.ts`). A
rule-based engine says, per piece, whether the chosen size is **tight, good or
loose** and which size to buy, and scores the outfit for **fit** and **look**
with a plain-language explanation. Rule-based styling helpers complete, match or
budget an outfit without overwriting the rider's own picks. Signed-in riders
save outfits (re-validated and re-scored by the server), reopen and edit them,
share them as a link without body data, and add the whole outfit to the
persistent server cart in one transaction.

**Why it is more than CRUD.**
- **Matching and scoring logic** with documented rules and two size systems,
  shared by the browser (instant feedback) and the server (the authority).
- **Constraint search and recommendation** (budget cap, protected user picks).
- **Perception and 3D**: on-device pose estimation, a morphed rigged avatar,
  per-product meshes from an offline image-to-3D pipeline with measurable
  quality gates (segmentation score, photo alignment correlation/IoU, torso gates).
- **Transactional integration** with saved outfits and the cart in PostgreSQL.
- **Evaluation**: automated acceptance tests plus recorded browser journeys (§6).

Third-party technology (three.js, react-three-fiber, drei, postprocessing,
MediaPipe, TripoSR, rembg/u2net, SAM ViT-B, MB-Lab avatar, ambientCG textures)
is separated from the project's own logic in
[advanced-feature.md §5](advanced-feature.md#5-inventory-third-party-technology-vs-application-specific-logic).

## 2. Acceptance criteria

| ID | Criterion |
|---|---|
| AC1 | For each garment type the ideal size follows the right measurement: jackets and armour from chest, trousers from waist, helmet / gloves / boots from height. |
| AC2 | Each worn piece gets a verdict (tight / good / loose), the ideal size, and a sentence of advice. |
| AC3 | The fit score is 100 for an ideal size and never rises as the size error grows; too small and too big by the same amount score the same. |
| AC4 | The look score rewards a complete outfit (jacket, gloves, trousers, boots) and a coherent colour palette, and lists missing pieces. |
| AC5 | Overall = 60% fit + 40% look, with grades A ≥ 85, B ≥ 70, C ≥ 55, D ≥ 35, else F. |
| AC6 | Deterministic: the same input always gives the same output, inputs are not modified, and piece order does not matter. |
| AC7 | Product sizes are honoured in their own system: boots in EU sizes map onto the engine scale; unknown sizes are rejected, not guessed. |
| AC8 | A saved outfit is validated and scored by the server; a client cannot store its own score or an item the catalog does not sell. |
| AC9 | "Add outfit to cart" writes every piece to the signed-in rider's server cart in one transaction, skips variants already there, and prices are computed by the server. |
| AC10 | Saved outfits and cart lines persist across an API restart. |
| AC11 | A guest cart is merged into the account cart at sign-in; lines still needing a size or colour stay local and the rider is told. |
| AC12 | Styling helpers never overwrite the rider's own picks; a budget outfit respects a hard price cap or explains why it cannot. |

## 3. Algorithm and rules

Source: [`src/features/fitting-room/fit.ts`](../../src/features/fitting-room/fit.ts)
(full detail and the other rule modules: [advanced-feature.md §4](advanced-feature.md#4-algorithms-and-business-rules-application-specific)).

| Garment | Measurement | Band upper bounds (cm) → size |
|---|---|---|
| Jacket, protection | Chest | < 86 XS, < 94 S, < 102 M, < 110 L, < 119 XL, else XXL |
| Trousers | Waist | < 74 XS, < 82 S, < 90 M, < 99 L, < 108 XL, else XXL |
| Helmet, gloves, boots | Height | < 162 S, < 172 M, < 182 L, < 192 XL, else XXL |

**Boots** (EU sizes): ≤ 38 XS, 39–40 S, 41–42 M, 43–44 L, 45–46 XL, ≥ 47 XXL.
**Verdict:** `delta = chosen − ideal` (size steps): ≤ −1 tight, 0 good, ≥ 1 loose.
**Fit score:** 100 / 72 / 42 / 18 per piece for an error of 0 / 1 / 2 / 3+ steps,
averaged over worn pieces. **Look score:** `100 × (0.6 × completeness + 0.4 ×
harmony)`, harmony from the hues of the worn colours. **Overall:**
`round(0.6 × fit + 0.4 × look)`, graded by AC5.

**Server-side rules** ([`server/src/outfitRules.ts`](../../server/src/outfitRules.ts)):
each item must be a catalogue product, worn in its own slot, in a colourway and
size it is sold in, at most one per slot; the server computes the scores with
the same engine; unknown request fields (such as a client score) are rejected.
**Cart** ([`server/src/routes/cart.ts`](../../server/src/routes/cart.ts)): an outfit
is validated piece by piece (one bad piece → nothing written), inserted in one
transaction, existing variants skipped, prices from the catalogue.

## 4. AI use

| | |
|---|---|
| **Coding assistant** | Claude Code (Anthropic), desktop app |
| **Model** | Claude Opus 5.5 (`claude-opus-5-5`) for the work in ai-limitations-evidence.md; the session transcripts also record turns by `claude-opus-4-8` (8 Dec 2026) and `claude-fable-5-2` (8–11 Dec 2026) |
| **AI models inside the feature** | TripoSR (Stability AI / Tripo AI, MIT), rembg `u2net`, Segment Anything ViT-B (via rembg ONNX) — offline asset pipeline; MediaPipe Pose Landmarker — in the browser |
| **Access dates** | Claude Code session transcripts for this project folder are dated 11 August 2026 – 11 December 2026; the Fitting Room asset work and the four limitation cases are in the transcripts of 8–11 December 2026. *[Students: confirm against your own records.]* |

**Representative prompts (verbatim from the session transcripts).**
- "my issue is the dark arm / and overlap here / also the raised porsture gets stuck i n the bidy"
- "can u use my actual garments form the catalo"
- "i need u to research what humans look like before coding"
- "why does it look blurry" (11 Dec 2026, 14:44 UTC) · "all outfits looks blurry" (14:46 UTC)
- "only items that are good adn rendered should be in the catalog" (11 Dec 2026, 18:22 UTC)
- Pasted brief (11 Dec 2026, 17:51 UTC): "The previous single-object cropping and watershed segmentation attempts were unsuccessful."

**What the AI produced.** The fit engine, the 3D posing and garment-fitting
code, the offline reconstruction pipeline scripts, the server-side validation,
scoring and cart, and the automated tests.

**Observed failures and limits of the AI.** Earlier cases (1–8) are from the
first version of this report; cases A–D are documented reproducibly, with
prompts, inputs, fixes and validation numbers, in
[ai-limitations-evidence.md](ai-limitations-evidence.md).

| # | What the AI did | What was wrong | How it was found |
|---|---|---|---|
| 1 | Scored the Unity prototype's "Fit" from the number of items worn | A fit score that ignored size | Code review requested by the student |
| 2 | Posed the arms assuming an unrotated parent bone | Arms stuck out sideways | Visual check |
| 3 | Built the 3D body in a React memo that wrote to refs | The visible body was never posed in development | Debugging |
| 4 | Pulled the jacket toward the body per vertex | Layers tore through each other | Close-up screenshot |
| 5 | Added cloth folds at full strength | Torso looked ribbed | Close-up screenshot |
| 6 | Recommended a third-party avatar pack as "realistic" | Low-poly and stylised | Rejected by the student |
| 7 | Let the room score boots in letter sizes | Catalogue sells EU 39–46 | Server catalogue validation → `400` |
| 8 | Assumed one rotation orients every generated helmet | Photos shot from different angles | Reviewing all photos and renders |
| A | Separated boot pairs with foreground masks, then SAM via rembg | 24/25 "one blob"; rembg ORs SAM's candidates → whole pair | Logs; fixed by decoding candidates separately: 17/24 isolated, 15 integrated |
| B | Generated jackets with TripoSR at the default 85 % framing | 24 failures (fused sleeves, flaps, wrong category) | Failure classification; 0.70 framing recovered 7/15 |
| C | Used TripoSR's per-vertex colour | Blurry gear | Owner: "why does it look blurry"; fixed by photo projection with measured corr/IoU |
| D | Put clear coat over photographed reflections; missed floating zip teeth | Helmets looked like glass; wire-like zip | Visual review; reflection damping; zip fix script |

**What this shows.** The AI wrote the engine, pipeline and plumbing quickly but
could not judge its own output: most errors were caught by a person looking at
the result, by a domain fact it had not checked, or by an independent rule or
metric. Some of its own reports also contained details the data files
contradict (ai-limitations-evidence.md, Cases B and D2), so every number in
this package was re-checked against the data files.

## 5. Student contribution

> **[to be completed by the students]** — each substantive contribution
> explained in your own words and linked to evidence. Do not invent a
> percentage of human authorship.

- **Requirements.** Which requirements did you set, and which AI suggestions did you reject or redirect?
- **Design decisions.** Which decisions were yours, and why?
- **Implementation.** Which code did you write or change yourself?
- **Debugging.** Which problems did you find, and how? (Several failures in §4 were found by looking at the result — say which were yours.)
- **Integration and validation.** What did you test yourself, on which devices, with which inputs?
- **Authorship of the pasted briefs** quoted in ai-limitations-evidence.md.
- **Evidence.** Screenshots, notes, test output (the folder is not a git repository; do not back-date history).

## 6. Test evidence

Full results: [evidence/test-results.md](evidence/test-results.md); acceptance
table with sources: [advanced-feature.md §6](advanced-feature.md#6-acceptance-and-edge-case-test-results-recorded-results-only).

| Criterion | Evidence | Result (11 Dec 2026) |
|---|---|---|
| AC1–AC7 + edge cases | `server/test/fit-engine.test.ts` (25 tests) | 25 pass |
| AC8 | API outfits suite (11 tests); live smoke steps 24–35 (server scores 93/A, re-scored to 88 after a size change; invalid items → 400) | pass |
| AC9 | API cart suite (15 tests); smoke steps 47–49, 59; browser: "Add outfit" wrote 5 cart rows, subtotal EGP 86,999 | pass / observed |
| AC10 | Restart test; browser: 5 cart rows and the saved outfit returned after an API restart | pass / observed |
| AC11 | Browser: guest cart of 10 lines → "9 items … moved into your account cart; 1 still needs a size or colour" | observed |
| AC12 | Browser journeys 8 and 9 (only empty slots filled; EGP 86,999 within a 90,000 budget, 5,000 refused with the reason) | observed |
| Whole suite | `npm test` 87 / 87; `npm run smoke` 72 / 72 | pass |

**Before and after (failure 7).** Before: boots saved as "XL" for a product sold
only in EU sizes. After: the room offers EU sizes and the server rejects a
letter size, e.g. *"TCX Longmile Touring boot" is not stocked in size "L"
(available: 39, 40, 41, 42, 43)*.

## 7. Known limitations and future improvements

- **Size bands are rules of thumb**, not brand size charts; **no ground-truth
  fit evaluation**. *Improvement:* per-brand charts; compare with return data.
- **Boots and gloves are sized from height.** *Improvement:* ask for shoe size and hand size.
- **Photo measurements are single-image estimates**, and the photo flow loads
  MediaPipe from the internet.
- **3D realism:** gloves share one generic model; 17 jackets, 10 boots and 4
  helmets are held back from the shop; textures carry baked studio lighting;
  garment backs are inferred; the right boot mirrors the left.
- **Untested modules:** styling, explanation, sharing and photo estimation have
  no automated tests (browser journeys only).
- **Saved outfits keep the measurements they were scored with.**
