# AI limitations — reproducible evidence (Milestone 2, Phase 4)

Four cases where an AI system did not do what was needed, how it was noticed,
what was decided and built instead, and what the evidence files show. Every
number below was re-checked against the files named in the "Evidence" lines on
11 December 2026. Where a document and a data file disagree, the data file is
quoted and the disagreement is stated.

## AI systems involved

| Role | System | Where its input/output is kept |
|---|---|---|
| Coding assistant (wrote the pipeline and app code, proposed fixes) | **Claude Code** (Anthropic), model **Claude Opus 5.5** (`claude-opus-5-5`) for all four cases below. The transcripts also record a few turns by `claude-opus-4-8` (8 Dec 2026) and `claude-fable-5-2` (8–11 Dec 2026, last turn 11 Dec 14:43 UTC) in the earlier session. | Session transcripts `~/.claude/projects/C--Users-Hussein-Hashish-Desktop-bikergang-work/71f91926-….jsonl` (owner messages 8 Dec 2026 18:39 UTC – 11 Dec 2026 15:14 UTC) and `1e92ddc7-….jsonl` (11 Dec 2026 15:10 – 19:15 UTC). **Access dates = those timestamps.** |
| Image → 3D model | **TripoSR** (`stabilityai/TripoSR`, `model.ckpt`; MIT, "Copyright (c) 2024 Tripo AI & Stability AI"), run locally | `C:\Users\Hussein Hashish\Desktop\bikergang-img2mesh` |
| Background removal | **rembg 2.0.90**, model `u2net` | same |
| Instance masks | **Segment Anything ViT-B** (`sam_vit_b_01ec64`), through rembg's ONNX session, onnxruntime 1.32.0 | same |

**About the prompts.** Quotes are copied verbatim from the transcripts (typos
kept), with the UTC timestamp and file. Short lines were typed by the owner.
Lines marked *(pasted brief)* come from long briefs the owner pasted into the
chat; whether those briefs were drafted by the owner alone or with another tool
is not recorded in the transcript — the students should state this in §5.
The transcripts are not copied here.

---

## Case A — Overlapping boot pairs: segmentation returned the whole pair

| Field | Evidence |
|---|---|
| **Problem** | 24 of the 25 remaining footwear products are photographed as an overlapping **pair**. TripoSR needs one object, so one boot must be isolated first. |
| **AI tools/models** | rembg `u2net` + connected components (first attempt, written by the coding assistant); SAM ViT-B via rembg (second attempt); Claude Code (Opus 5.5) wrote both attempts and the fix. |
| **Prompt (owner)** | *(pasted brief, 1e92, 2026-12-11T17:51:46Z)* "The majority of footwear product photographs contain overlapping pairs of boots or riding shoes. The previous single-object cropping and watershed segmentation attempts were unsuccessful." and "Do not assume that an ordinary foreground segmentation mask can separate overlapping objects correctly." Earlier, typed (71f9, 2026-12-08T21:33:20Z): "yes generate the other 25 helmets and try the boots". |
| **Model input** | One product photo per boot (list: `bikergang-img2mesh/footwear_todo.txt`, 24 lines). First attempt: u2net mask → `binary_opening(iterations=2)` → `ndimage.label`; needs ≥ 2 blobs, second ≥ 0.45 × first (`boots.py` `one_boot()`, lines 34–51). SAM attempt: single point prompts on the photo, through rembg's SAM session. |
| **Expected** | One complete boot per photo. |
| **Actual** | First attempt: `boot_new_regen.log` shows **24 × "SKIP one blob"** and 1 generated boot (dainese-vector-adventure-boot, previously rejected visually). A watershed split was also tried and failed (described in `Desktop\bikergang-phase-report-20261211-1944\REPORT.md` §3, image `05_boot_split_attempt_failed.png`; **the watershed code itself is not on disk**). SAM through rembg returned the **whole pair** for a point on one boot. |
| **Limitation** | (1) Foreground segmentation has no notion of *instances*: two touching boots are one foreground object. (2) rembg's SAM wrapper merges SAM's multiple candidate masks: `rembg/sessions/sam.py` `_PreparedSamImage._predict`, lines 250–254, loops `for m in masks[0, :, :, :]: mask[m > 0.0] = [255, 255, 255]` — a union of all candidates, so the "single boot" candidate is lost. (3) The coding assistant's first two approaches assumed a mask would separate the pair — exactly what the brief warned against. |
| **Reproduction** | (1) In `bikergang-img2mesh` (its `.venv`): `import boots, rembg; boots.one_boot("<photo from footwear_todo.txt>", rembg.new_session("u2net"))` → `(None, "one blob")` for the pair photos (the recorded run is `boot_new_regen.log`). (2) `rembg.remove(img, session=rembg.new_session("sam"), sam_prompt=[{"type": "point", "data": [x, y], "label": 1}])` with one point on the front boot → the returned mask covers both boots. (3) `python footwear_preprocess.py out-footwear <img>=<slug> …` → per-candidate scores in `_footwear_segmentation.json`. |
| **Corrective decision** | Use SAM, but call its decoder directly and keep every candidate mask separate; choose a candidate by explicit, explainable scoring; **flag, never guess** when no candidate is one boot. |
| **Implemented solution** | `bikergang-img2mesh/footwear_preprocess.py`: `sam_masks()` (lines 45–60) runs `prepared._decoder.run` on the cached embedding and keeps the candidates; `clean()` (35–42) fills holes, keeps the largest piece; prompts are a 5 × 3 point grid (lines 84–86) on a 640 px copy; score = solidity × (1.0 if the mask is 35–85 % of the pair else 0.35) × (0.6 + 0.4 × sole coverage) (line 97); score < 0.45 → flagged (line 109). |
| **Validation** | `out-footwear/_footwear_segmentation.json`: **24 products, 17 ok** (scores 0.679–0.88), **7 flagged** (0.263–0.303, mask = 97–99 % of the pair): agv-circuit, forma-circuit, hjc-horizon, kriega-circuit, randg-apex, rev-it-horizon, sw-motech-circuit. Visual review of the 17 3D results rejected 2 (Givi Vantage: detached strap; Oxford Horizon: curled loops) → **15 integrated**; `out-tex/boot/_attach_report.json` lists exactly those 15. Images: `Desktop\bikergang-phase5-report-20261211-2014\03_SAM_single_boot_segmentation_17.png`, `04_boot_3d_review_17.png`, `01_15_new_boots_in_fitting_room.png`. |
| **Remaining limitation** | 7 pairs overlap so much that SAM never proposes one boot alone (need a person-drawn box prompt or single-boot photos); the right boot is the mirrored left; hidden parts of the boot are inferred by TripoSR. |

---

## Case B — TripoSR jacket reconstructions: fused sleeves and torn flaps

| Field | Evidence |
|---|---|
| **Problem** | Jackets generated by TripoSR from one photo must be "un-posed" and bound to the avatar's skeleton. In many products the sleeves were partly merged with the torso, so un-posing tore flaps or left holes. |
| **AI tools/models** | TripoSR (generation); Claude Code (Opus 5.5) wrote the fitting/validation code and diagnosed each failure. |
| **Prompt (owner)** | Typed (71f9, 2026-12-11T08:12:19Z): "try the jacket". Typed while the assistant was working (71f9, 2026-12-11T14:47:00Z): "there are trasparent gaps" (gaps seen in the generated jacket close-up). *(pasted brief, 1e92, 2026-12-11T17:51:46Z)*: "Recover the 24 failed torso products." and "For each failed reconstruction, determine the actual reason it was rejected." Earlier *(pasted brief, 1e92, 17:39:09Z)*: "Do not replace TripoSR merely because newer models exist." |
| **Model input** | One front product photo, background removed with u2net, resized so the product fills **85 %** of the frame — the default in `jacket_gen.py:58` (`FG_RATIO`, default "0.85") and in TripoSR's own `run.py` (`--foreground-ratio` 0.85). Conditioning images: `out-jacket-v2/*_cond.png` (42 files, measured foreground 0.848–0.851). |
| **Expected** | A jacket mesh with separable sleeves that follows the arms in every pose without tearing. |
| **Actual** | `bikergang-img2mesh/reports/torso_failures.json`: **24 failures** — 9 wrong category (5 one-piece suits, 2 jacket + trouser sets, 2 leggings), 6 visual (flaps/holes), 6 metric (borderline gates), 3 generation "sleeves fused" (arai-circuit, quad-lock-vector, tcx-circuit). |
| **Limitation** | A single-image generator invents the occluded geometry and often closes the gap between arm and torso; the mesh is one surface with no garment parts. Separately, 9 of the 24 were not jackets at all — a catalogue-data problem the AI pipeline could not detect by itself before fitting. |
| **Reproduction** | `FG_RATIO=0.85 LIST=<slugs> OUT=<dir> bash run_torso_batch.sh` then `python validate_torso.py` with `OUT`/`LIST`/`VALIDATION` set; inspect the fit sheets. |
| **Corrective decision** | Classify every failure by cause first (not one blanket retry); stop treating suits/sets/leggings as jackets; retry the tearing cases with a **different framing** (product fills 70 % of the frame) so the arm–torso gap is more visible to the generator; keep TripoSR. |
| **Implemented solution** | Retry list `torso_retry.txt` (15 products) generated with `FG_RATIO=0.70 LIST=torso_retry.txt OUT=out-jacket-v3 bash run_torso_batch.sh` (log `torso_retry.log`); the 15 conditioning images `out-jacket-v3/*_cond.png` measure 0.698–0.701 foreground. Automated gates in `validate_torso.py` (line 84: torn < 4 %, scraps < 1 %, confident weights ≥ 75 %, photo aligned corr ≥ 0.6 or IoU ≥ 0.75, coverage ≥ 15 %) plus a recorded visual verdict. |
| **Validation** | `torso_validation_v3.json` (15 products): **7 pass both** (alpinestars-vector, arai-horizon, dainese-vantage, forma-apex, rev-it-apex, rev-it-vector, schuberth-vantage); 4 fail automated (arai-circuit, puig-vector — sleeves fused; givi-circuit, quad-lock-vector — metrics); 4 fail visual (held-vantage, shoei-vantage, tcx-circuit, scorpion-nomad — rear-only photo). Jackets offered rose from 18 to 25 of 42 (phase-5 report, coverage table). Image: `05_torso_retry_fit_sheets.png`, `02_7_recovered_jackets_in_fitting_room.png`. |
| **Discrepancy found** | The phase-5 REPORT.md §2 regroups the failures as "tearing 12 / fused 3" and names Puig Vector as fused and TCX Circuit as tearing; `torso_failures.json` says the opposite for those two (the report appears to use post-retry outcomes). The JSON is the primary record. |
| **Remaining limitation** | 8 of the 15 retried still fail; suits, sets and leggings need their own pipelines; 17 jackets are held back from the shop (phase-6 curation). |

---

## Case C — Blurry gear: per-vertex colour from TripoSR

| Field | Evidence |
|---|---|
| **Problem** | Generated gear looked soft and washed out compared with the product photos. |
| **AI tools/models** | TripoSR (its colour output); Claude Code (Opus 5.5) explained the cause and built the projection. |
| **Prompt (owner)** | Typed (71f9, 2026-12-11T14:44:59Z, re-sent 14:45:54Z): "why does it look blurry"; (71f9, 14:46:10Z): "all outfits looks blurry". *(pasted brief, 71f9/1e92, 2026-12-11T15:13:53Z)*: "The current jacket remains visually blurry and washed out. Investigate the existing vertex-colour pipeline and implement a UV-based texture experiment". |
| **Model input** | Same as Case B: one background-removed product photo at 85 % framing. |
| **Expected** | Product-level detail (logos, stitching, panels) on the 3D gear. |
| **Actual** | TripoSR stores **one colour per mesh vertex** (about 50 000 points on a jacket, roughly one every 5 mm per the assistant's explanation at 14:46:01Z), interpolated across faces — fine detail is lost by construction. |
| **Limitation** | The generator's output representation, not the renderer, limits sharpness; the AI model cannot recover detail it never stored. |
| **Reproduction** | Load any `out-*/…glb` produced before photo attachment (vertex colours only) next to its source photo; or render a product with the photo blend disabled (weight 0 in `surface.ts`). |
| **Corrective decision** | Keep TripoSR's geometry, but take colour from the **original photo**, projected back through the camera TripoSR used — and measure alignment instead of trusting it. |
| **Implemented solution** | `jacket_fit.py` `photo_projection()` (lines 187–227: TripoSR's input camera on +X of its Z-up frame, perspective, distance 1.9) and `photo_texture()` (230–281: grid search over scale 0.94–1.06 and ±16 px offsets maximising Pearson correlation between photo and vertex colours on camera-facing vertices; depth test, mask-edge and facing falloff give a per-vertex weight; silhouette IoU at line 279). `attach_photo.py` proves vertex correspondence (`similarity_residual()`, tolerance 1e-3; 0.02 for trousers) before writing the weight into the vertex-colour alpha. Browser: `surface.ts` `applyPhotoBlend()` mixes photo and vertex colour by that weight. |
| **Validation** | `out-tex/*/_attach_report.json`, all entries ok: **helmets n = 28**, corr 0.622 / **0.795** / 0.954 (min/median/max), IoU 0.66 / **0.913** / 0.962; **boots n = 15**, corr 0.502 / **0.726** / 0.856, IoU 0.833 / **0.928** / 0.977; **trousers n = 6**, corr 0.475 / **0.781** / 0.878, IoU 0.859 / **0.888** / 0.91. No product fails both gates (corr < 0.6 **and** IoU < 0.75). Boot textures re-projected at full resolution: e.g. 516 → 728 px (phase-6 REPORT, item 2). |
| **Remaining limitation** | Studio lighting and reflections are baked into the photos (see Case D); photos are front-only, so backs keep generated colour; jacket metrics live in `*_fit.log` / torso validation files, not in `out-tex`. |

---

## Case D — Helmets looked like glass; floating zip teeth on the jacket template

### D1 Helmet "glass/chrome" look

| Field | Evidence |
|---|---|
| **Problem** | Photo-textured helmets looked like glass or chrome. |
| **AI tools/models** | TripoSR + photo projection (Case C) produced the textures; Claude Code (Opus 5.5) had given the helmet material a clear coat and full specular. |
| **Prompt (owner)** | *(pasted brief, 1e92, 2026-12-11T17:39:09Z)*: "Correct excessive reflections, irregular shell geometry, inaccurate visor shapes and incorrect head visibility." and "Investigate whether photographic reflections are baked into the existing textures." (The word "glass" does not occur in the owner's prompts; it is the assistant's own description in the phase report.) |
| **Model input** | Product photos of glossy helmets shot under studio lights. |
| **Expected** | Painted shell look under the room's lighting. |
| **Actual / root cause** | The photos already contain the studio's reflections; a clear coat and full specular were lit **on top** (lighting twice) — `Desktop\bikergang-phase-report-20261211-1944\REPORT.md` §2.1. |
| **Limitation** | The image-to-3D + projection pipeline cannot separate albedo from lighting (no "delighting"); the coding assistant's first material choice did not account for this. |
| **Reproduction** | In `src/components/gear/surface.ts` set the damping factors (0.75, 0.5) to 0 and view any photo-textured helmet in the Fitting Room. |
| **Implemented solution** | `surface.ts` `applyPhotoBlend()` (lines 40–77): after `lights_physical_fragment`, `photoW = clamp(vColor.a)`; `clearcoat *= 1 − 0.75·photoW`; `specularColor`, `specularF90 *= 1 − 0.5·photoW`. Surfaces the photo never saw keep the full material. |
| **Validation** | Before/after image `01_helmet_reflections_before_after.png`; the report judges the result "real but moderate (satin paint instead of glass)". This is a visual judgement; there is no numeric metric. |
| **Remaining limitation** | 2 helmets (Randg Circuit open-face, Rukka Vector) are held back because a photographed reflection was projected as a white slab on the visor (`curation.json`); visor/shell part segmentation is not built (phase-6 RESEARCH proposes SAM 2.1-Tiny). |

### D2 Floating zip teeth on the generic jacket template

| Field | Evidence |
|---|---|
| **Problem / prompt** | *(pasted brief, 71f9/1e92, 2026-12-11T15:13:53Z)*: "Floating wire-like geometry around the chest The side-view close-up shows a repetitive wire-like structure protruding from the front of the jacket." |
| **Cause** | In the source template GLB the 38 zip tooth pieces sit in front of the zip tape. The script's docstring says 2.3–2.8 cm; re-running it on the backup `Desktop\bikergang-backups\20261211-171406\gear-jacket.orig.glb` (11 Dec 2026, output to a scratch file) printed "zip tapes: 2, teeth: 38; teeth moved: 38; shift z: min -3.10 cm, median -2.71 cm, max -2.69 cm". **The 2.3 cm lower bound in the docstring and notes is not reproduced; the measured shifts are 2.69–3.10 cm.** |
| **Fix / validation** | `bikergang-img2mesh/fix_template_zip.py` moves each tooth in Z so its back sits 1 mm behind the tape's front edge (POSITION only, idempotent). On the live `public/models/gear-jacket.glb` it reports "nothing to move (already fixed)". Image: `jacket-zip-fix-before-after.png` (side-session notes folder). Reproduce: `python fix_template_zip.py <orig.glb> <out.glb>`. |
| **Limitation shown** | The AI-assisted fitting work had not noticed a defect in a third-party asset until a person inspected the close-up. |

---

## What these cases show (summary for the report)

1. **Generative models fail on inputs outside their assumptions** (pairs instead of one object; occluded sleeves) — and a library wrapper can hide a model's useful output (rembg ORing SAM's candidates).
2. **The coding assistant's first fix was often the obvious one that the brief had already ruled out** (foreground masks for overlapping boots; clear coat on photographed reflections), and some of its own reports contained details the data files contradict (Case B discrepancy; Case D2 range).
3. **What worked was measurement:** explicit scores and gates (segmentation score, correlation/IoU, torso gates), recorded per product in JSON, plus a human visual review that rejected outputs the metrics passed (2 boots, 4 jackets).

The students' own role in noticing, deciding and validating each case belongs in report §5 **[to be completed by the students]**.
