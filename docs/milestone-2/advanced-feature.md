# Phase 4 — Advanced feature: the 3D Virtual Fitting Room (technical material)

This is the technical back-up for the Phase 4 report
([phase4-advanced-feature-report.md](phase4-advanced-feature-report.md)). It
describes the feature **as it stands on 11 December 2026**, read from the code.
Third-party technology and the project's own logic are listed separately (§5).
The acceptance table (§6) contains **only results that were actually recorded**,
each with its source.

## 1. Definition

The Virtual Fitting Room (`/fitting-room`, `src/components/FittingRoom.tsx`,
`src/components/AvatarModel.tsx`) lets a rider:

1. create a body profile — from a photo (pose landmarks estimated **on the
   device**) or from height + build;
2. see a rigged 3D avatar morphed to those measurements, dressed in **real
   catalogue products** (per-product 3D models for helmets, jackets, trousers and
   boots; one generic model for gloves), in the chosen colourway and size;
3. get a per-piece size verdict (tight / good / loose, ideal size in the
   product's own size system), a fit score, a look score and a grade, with a
   plain-language explanation;
4. use rule-based styling ("Style it for me": complete / match / all-black /
   same brand / themes / budget / random, all undoable);
5. **save** the outfit to the account (server re-validates and re-scores it),
   reopen and edit it from *My outfits*, share it as a link, and **add the
   whole outfit to the persistent server cart** in one transaction.

## 2. Customer problem

Motorcycle gear is bought online without trying it on. Each garment sizes from
a different body measure (jacket — chest, trousers — waist, boots — EU shoe
size), brands differ, and riders end up returning gear or riding in gear that
fits badly and protects less. Riders also cannot see a complete outfit (helmet
to boots, colours together) before buying several expensive items.

## 3. Acceptance criteria

AC1–AC8 are unchanged from the report (fit engine + server authority). AC9–AC12
were added for the parts that now exist and were tested in the browser or
against the API.

| ID | Criterion |
|---|---|
| AC1 | Ideal size follows the right measurement per garment: chest (jacket, protection), waist (trousers), height (helmet, gloves, boots). |
| AC2 | Each worn piece gets a verdict (tight/good/loose), the ideal size and advice. |
| AC3 | Fit score is 100 at the ideal size, never rises as the error grows, symmetric. |
| AC4 | Look score rewards completeness (jacket, gloves, trousers, boots) and colour coherence; lists missing pieces. |
| AC5 | Overall = 60 % fit + 40 % look; grades A ≥ 85, B ≥ 70, C ≥ 55, D ≥ 35, else F. |
| AC6 | Deterministic, inputs not modified, order-independent. |
| AC7 | Product size systems honoured (EU boot sizes mapped; unknown sizes rejected, not guessed). |
| AC8 | A saved outfit is validated against the catalogue and scored **by the server**; client scores / unsold items rejected. |
| AC9 | "Add outfit to cart" writes every piece to the signed-in rider's **server cart** in one transaction, skips variants already in the cart, and the server computes prices. |
| AC10 | Saved outfits and cart lines persist across an API restart. |
| AC11 | A guest cart is merged into the account cart at sign-in; lines that still need a size or colour stay local and the rider is told. |
| AC12 | Styling helpers never overwrite pieces the rider picked; budget styling respects a hard price cap or explains why not. |

## 4. Algorithms and business rules (application-specific)

**Fit engine — `src/features/fitting-room/fit.ts`** (shared by browser and server):
- Ideal size bands — chest: < 86 XS, < 94 S, < 102 M, < 110 L, < 119 XL, else XXL;
  waist: < 74, < 82, < 90, < 99, < 108 → XS…XL, else XXL; height ("frame",
  helmet/gloves/boots): < 162 S, < 172 M, < 182 L, < 192 XL, else XXL.
- `engineSize()`: letter sizes pass through; EU sizes 30–55 map by bands
  ≤ 38 XS, ≤ 40 S, ≤ 42 M, ≤ 44 L, ≤ 46 XL, above XXL; anything else → `null` (rejected).
- Verdict: `delta = chosen − ideal` (size index): ≤ −1 tight, 0 good, ≥ 1 loose.
  Piece quality 100 / 72 / 42 / 18 for |delta| 0 / 1 / 2 / ≥ 3; fit = mean.
- Look: completeness (share of the 4 core slots) × 0.6 + palette harmony × 0.4.
  Harmony from HSL hues of "accent" colours (s > 0.22, 0.1 < l < 0.92): ≤ 1 colour
  1.0; ≤ 1 accent 0.96; hue spread ≤ 45° 0.92; 150–210° (complementary) 0.86;
  ≥ 3 accents spread > 120° 0.55; otherwise 0.72.
- Overall `round(0.6·fit + 0.4·look)`; grade cut-offs as AC5.

**Server authority — `server/src/outfitRules.ts`**: `resolveItems()` checks product
exists, slot matches the product, colourway and size are sold, one item per
slot (field-level `400`s); `scoreOutfit()` re-runs the same engine; strict
schemas reject client-sent scores.

**Styling rules — `src/features/fitting-room/recommend.ts`**: `scorePick()` =
3 × palette harmony + 1.2 × shared colour-name tokens + 1.5 × shared riding
style ("Urban commuting" ignored) + 0.3 same brand + 2 preferred style/colour +
0.5 × (rating − 3.5)/1.5 + small bonus for the item already worn. Greedy fill
order jacket → helmet → pants → boots → gloves → back; ties by name; locked
(rider-chosen) slots are respected. `budgetOutfit()` does an exhaustive search
over per-slot candidates (top 10 matches + 4 cheapest + current) under a hard
EGP cap.

**Explanation — `explain.ts`**: five labelled parts (style, colour ≥ 0.86 good /
≥ 0.72 ok, completeness, *estimated* size, "Manufacturer size chart: not available").

**Photo estimate — `estimate.ts`**: MediaPipe world landmarks → chest = shoulder
breadth × 2.35, waist = hip breadth × 2.55, hip = hip breadth × 2.9 (clamped);
confidence from landmark visibility, reduced when body length is implausible.
Only numbers are kept; the photo is not uploaded.

**Curation — `src/data/curated.ts`** (one rule for both the shop and the room):
helmets, jackets, trousers and boots are offered **only** if they have their own
validated model (`public/models/wear/index.json`) and are not excluded in
`curation.json`; protection (`back`) is off by owner decision; gloves always
(one generic model). Runtime wardrobe: helmet 26, jacket 25, pants 6, boots 20,
gloves 36, back 0.

**Session / share — `session.ts`, `share.ts`**: the room state is kept in
localStorage (`bg.fittingRoom.v1`, validated on load). A share link
`/fitting-room?look=<base64url {v:1,i:[[slug,colour,size]…]}>` carries products,
colours and sizes only — no body data or photos (≤ 8 items, ≤ 1 500 chars,
regex-checked).

**Cart integration — `src/store.tsx`, `server/src/routes/cart.ts`**: "Add outfit"
(`OutfitSummary.tsx`) → one `POST /api/cart/outfit {items}` when signed in
(guest: localStorage cart). The server validates every piece first (one bad
piece → `400`, nothing written), inserts in one transaction, skips existing
variants, and prices from the catalogue. Saving → `POST /api/outfits`; editing →
`PATCH /api/outfits/:id`; *My outfits* → `GET /api/outfits`, deep link
`?outfit=<id>` → `GET /api/outfits/:id`. Guest-cart merge at sign-in posts each
guest line to `POST /api/cart/items`; rejected lines stay local and the toast
reports "… moved into your account cart" / "… still need a size or colour".

**Offline 3D asset pipeline** (`C:\Users\Hussein Hashish\Desktop\bikergang-img2mesh`,
not part of the web app; produces the GLBs in `public/models/wear/`):
- `footwear_preprocess.py` — isolates one boot from a photo of a pair by
  decoding SAM's candidate masks **separately** and scoring them (solidity ×
  share-of-pair window × sole coverage); low scores are flagged, not used.
- `jacket_fit.py` — fits a TripoSR jacket to the avatar skeleton
  (bone-weight inpainting), and `photo_texture()` projects the product photo
  into TripoSR's input camera frame (grid search on scale/offset maximising
  colour correlation; silhouette IoU reported).
- `attach_photo.py` — attaches the projected photo to the final GLB after
  proving vertex correspondence (similarity residual); writes
  `out-tex/<cat>/_attach_report.json`.
- `validate_torso.py` — automated gates (torn < 4 %, scraps < 1 %, confident
  weights ≥ 75 %, photo aligned: corr ≥ 0.6 or IoU ≥ 0.75, coverage ≥ 15 %) plus a
  recorded visual verdict.
- `fix_template_zip.py` — moves the 38 floating zip teeth of the generic jacket template onto the tape.
- Browser side, `src/components/gear/surface.ts` `applyPhotoBlend()` blends the
  photo over vertex colours by the weight in vertex-colour alpha and **damps
  clear-coat (−75 %) and specular (−50 %) where the photo is used**, because the
  photo already contains the studio reflections.

### Why this goes beyond CRUD
- **Matching and scoring logic** with documented, tested rules (two size
  systems, verdicts, harmony, grades) — the same module is the browser's
  instant feedback and the server's authority.
- **Constraint search** (budget outfit) and rule-based recommendation with
  protected user choices.
- **On-device perception** (pose landmarks → measurements) and a **3D
  rendering** of real products on a morphed, rigged avatar.
- **A data pipeline with measurable quality gates** (segmentation scores,
  alignment correlation/IoU, torso gates) feeding what the shop may offer.
- **Transactional integration** with the persistent cart and saved outfits.

## 5. Inventory: third-party technology vs application-specific logic

| Third-party (used as-is) | Version / licence | Role |
|---|---|---|
| three.js | `^0.180.0` (MIT) | 3D rendering |
| @react-three/fiber | `^9.8.2` (MIT) | React renderer for three.js |
| @react-three/drei | `^10.7.9` (MIT) | `useGLTF`, `Environment`, `ContactShadows`, `OrbitControls` |
| @react-three/postprocessing / postprocessing | `^3.2.2` (MIT) | N8AO, Bloom, Vignette, SMAA |
| @mediapipe/tasks-vision (PoseLandmarker, `pose_landmarker_full.task`) | `^0.10.35` (Apache-2.0); WASM loaded from jsDelivr pinned at 0.10.14 | On-device pose landmarks |
| TripoSR (`stabilityai/TripoSR`, `model.ckpt`) | MIT (LICENSE: "Copyright (c) 2024 Tripo AI & Stability AI") | Single-image → 3D mesh (offline) |
| rembg 2.0.90 with `u2net` | MIT (rembg) | Background removal (offline) |
| Segment Anything ViT-B (`sam_vit_b_01ec64`) via rembg's ONNX session; onnxruntime 1.32.0 | Apache-2.0 (SAM) | Candidate masks for boots (offline) |
| MB-Lab human (`public/models/avatar.glb`, 71 bones, chest/waist/hip morphs) | generated with the MB-Lab Blender add-on — **licence terms to be confirmed by the students** | Avatar base mesh |
| ambientCG surface scans (Leather031, Leather038, Fabric082A, Fabric048, Fabric084) | CC0 1.0 (`public/textures/fabric/README.md`) | Material grain |
| Draco decoder (served from `/draco/`), Express, PostgreSQL, zod, bcryptjs, jsonwebtoken | – | Compression / backend |

| Application-specific (written for this project) | Files |
|---|---|
| Fit-and-look engine, EU size mapping | `src/features/fitting-room/fit.ts` |
| Server re-validation and re-scoring | `server/src/outfitRules.ts`, `routes/outfits.ts` |
| Recommendation / styling / budget search | `recommend.ts`, `looks.ts` |
| Explanation of the grade | `explain.ts` |
| Measurement estimate from landmarks, build classification | `estimate.ts`, `appearance.ts`, `profileStore.ts`, `avatar.ts` |
| Curation rule (shop = what the room renders) | `src/data/curated.ts`, `curation.json` |
| Product → wearable spec, wardrobe | `wearable.ts`, `catalog.ts` |
| Session persistence and share links | `session.ts`, `share.ts`, `src/features/shop/tryOn.ts` |
| Cart / outfit integration, guest merge | `src/store.tsx`, `OutfitSummary.tsx`, `SaveOutfit.tsx`, `server/src/routes/cart.ts`, `cartRules.ts` |
| Garment fitting and materials in the browser (photo blend, reflection damping) | `src/components/gear/*.ts`, `AvatarModel.tsx` |
| Offline pipeline: pair segmentation + scoring, photo projection + alignment metrics, skeleton fit with weight inpainting, attach with correspondence proof, torso gates, zip fix | `bikergang-img2mesh/footwear_preprocess.py`, `jacket_fit.py`, `attach_photo.py`, `validate_torso.py`, `fix_template_zip.py`, `regen_tripo.py`, `boots.py` |

The application-specific code was produced with heavy AI assistance (Claude
Code); see [ai-limitations-evidence.md](ai-limitations-evidence.md) and report §4.
Who decided, reviewed and tested what is for the students to state in report §5.

## 6. Acceptance and edge-case test results (recorded results only)

| # | Criterion | Test / journey | Result | Source (date) |
|---|---|---|---|---|
| 1 | AC1 | Band boundaries for chest, waist, height; one body → different sizes per garment | 4 / 4 pass | `server/test/fit-engine.test.ts`; [evidence/server-test-output.txt](evidence/server-test-output.txt) (11 Dec 2026) |
| 2 | AC2 | Verdict, ideal size and advice | 2 / 2 pass | same |
| 3 | AC3 | Monotonic, symmetric, averaged fit score | 3 / 3 pass | same |
| 4 | AC4 | Complete vs partial; clash vs neutral; helmet optional | 3 / 3 pass | same |
| 5 | AC5 | Grade A case; 60/40 blend; cut-offs | 3 / 3 pass | same |
| 6 | AC6 | 25 repeated runs identical; inputs unmodified; order-independent | 2 / 2 pass | same |
| 7 | AC7 | EU mapping; malformed sizes rejected; closest stocked size; advice in product sizes | 4 / 4 pass | same |
| 8 | Edge | Empty outfit; extreme bodies; all scores whole 0–100; single colour | 4 / 4 pass | same |
| 9 | AC8 | Server scores a valid outfit; rejects unknown product / wrong slot / unsold colour / unsold size / duplicate slot / client scores; re-scores on change; boots stored in EU sizes | pass (outfits suite) | `server/test/api.test.ts`; server-test-output.txt |
| 10 | AC8 | Live API: outfit saved with server scores fit 100 / look 83 / overall 93 / A; jacket changed Navy M → Black S re-scored to fit 91 / overall 88; colour, size, product, empty name, client scores → 400 | pass | [evidence/api-smoke-output.txt](evidence/api-smoke-output.txt) steps 24–35 (11 Dec 2026) |
| 11 | AC9 | API: add outfit by items / by saved id; existing variants skipped; one invalid piece → 400 and nothing written; another rider's outfit → 404 | pass | api.test.ts cart suite; smoke steps 47–49, 59 |
| 12 | AC9 | Browser, signed in: Fitting Room "Add outfit" wrote **5 cart rows** to PostgreSQL with server-computed line totals, **subtotal EGP 86,999** | observed | Verification by the project session on 11 Dec 2026 (reported to this package; no screenshot in this folder) |
| 13 | AC10 | After stopping and restarting the API, `GET /api/cart` still returned the 5 rows and `GET /api/outfits` the saved outfit | observed | same session, 11 Dec 2026 |
| 14 | AC10 | Automated: records persist across a full server + database restart (incl. cart) | pass | api.test.ts "sessions end properly, and data survives a restart" |
| 15 | AC11 | Guest cart of 10 lines merged at sign-in: "9 items … moved into your account cart; 1 still needs a size or colour" | observed | same session, 11 Dec 2026 |
| 16 | Journey 1 | Product → colour and size → try on → add to cart | ✅ | `Desktop\bikergang-fitting-room-shopping-REPORT.md` (browser, 11 Dec 2026) |
| 17 | Journey 2 | Build an outfit and add the selected items | ✅ | same |
| 18 | Journey 3 / AC9 | Same outfit twice → no duplicate quantities ("3 added · 1 already", then "4 already in cart") | ✅ | same |
| 19 | Journey 4 | Different size or colour → separate lines | ✅ | same |
| 20 | Journey 5 | Fitting room opened from the cart | ✅ | same |
| 21 | Journey 6 | Save and restore after a refresh (avatar and outfit restored) | ✅ | same |
| 22 | Journey 7 | Open a saved outfit and buy its products (throwaway account) | ✅ | same |
| 23 | Journey 8 / AC12 | Complete an outfit without overwriting picks (only empty boots and gloves filled) | ✅ | same |
| 24 | Journey 9 / AC12 | Budget outfit: EGP 86,999 inside a 90,000 budget; 5,000 refused with the reason | ✅ | same |
| 25 | Journey 10 | Mobile: full-body framing, collapsible bar | ✅ | same |
| 26 | Journey 11 | Unsupported product → "…isn't available in the fitting room yet" | ✅ | same |
| 27 | Journey 12 | Existing (old-format) cart survives migration | ✅ | same |
| 28 | Pipeline | Boot isolation from pair photos: 17 / 24 isolated (scores 0.679–0.88), 7 flagged (0.263–0.303); 15 integrated after visual review | recorded | `bikergang-img2mesh/out-footwear/_footwear_segmentation.json`; phase-5 REPORT §1 |
| 29 | Pipeline | Jacket retry at foreground ratio 0.70: 7 / 15 pass automated + visual gates | recorded | `bikergang-img2mesh/torso_validation_v3.json` |
| 30 | Pipeline | Photo alignment: helmets n = 28 corr median 0.795, IoU median 0.913; boots n = 15 corr 0.726, IoU 0.928; trousers n = 6 corr 0.781, IoU 0.888; no product fails both gates | recorded | `bikergang-img2mesh/out-tex/*/_attach_report.json` |

Notes on rows 16–27: that report was written **before** the server cart
existed (its "Remaining limitations" says the cart lived in localStorage); the
journeys were re-checked against the server cart only as far as rows 12–15
record. Rows 12, 13 and 15 are observations relayed from the project's own
verification session; they are not reproduced by an automated test in this
package (rows 11 and 14 cover the same behaviour automatically).

**Not tested** (no automated tests exist): `recommend.ts`, `explain.ts`,
`share.ts`, `session.ts`, `estimate.ts`, `curated.ts` — there are no frontend
unit tests in `src/`. Their behaviour is evidenced only by the browser journeys above.

## 7. Known limitations

- Size bands are rules of thumb, not brand size charts; no ground-truth fit data.
- Photo measurements are single-image estimates; the photo flow downloads
  MediaPipe WASM (jsDelivr, 0.10.14) and the model (Google storage) at runtime —
  it needs internet, and the WASM version differs from the installed JS package (0.10.35).
- Gloves use one generic model; 17 jackets, 10 boots and 4 helmets are held back
  (phase-6 report); textures contain baked studio lighting; backs of garments
  are inferred by the generator; the right boot mirrors the left.
- The `back` (protection) slot is still scored by the engine but never offered.
- Guest-cart merge is one request per line (not one transaction).
