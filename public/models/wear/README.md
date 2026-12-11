# Dedicated product models (photoreal upgrade)

The fitting room dresses the avatar in every catalog product using **parametric
templates**: one rigged garment per slot, reshaped to the product's cut and
painted with its finish and colourway (see `src/features/fitting-room/wearable.ts`).

For true per-product realism, drop in a model made for that exact product:

1. Name the file after the product slug: `public/models/wear/<slug>.glb`.
   Example: `agv-horizon-leather-jacket.glb`.
2. Add the slug to `index.json` in this folder:
   `["agv-horizon-leather-jacket"]`.

No code change is needed. When the product is worn, the studio loads this model
in place of the template. Until it finishes loading, the template is shown.

## Requirements for a model

- Skinned to the avatar skeleton in `public/models/avatar.glb`: the same 71 bone
  names (`pelvis`, `spine01`, `upperarm_L`, `hand_L` …), the same bind pose
  (A-pose) and the same bind transforms. The easiest route is to author it in
  Blender on top of `avatar.glb`, then use Data Transfer to copy the body's
  vertex weights to the garment.
- Optional shape keys `morph_chest`, `morph_waist` and `morph_hips`, so the
  garment follows the body-shape morphs.
- PBR materials (base colour, normal, roughness/metal) baked from the real
  product. The model keeps its own materials and is not recoloured.
- Glove, boot and jacket cuts are authored into the model, so the parametric cut
  is not applied.
- Keep each file under about 3 MB: Draco or meshopt compression, 2K textures.

## Helmets

A helmet model does not need a skeleton: it is a rigid object attached to the
head bone. Drop `<slug>.glb` here and list it in `index.json` as an object when
it needs placing:

```json
{ "slug": "givi-apex-open-face-helmet", "yaw": -15 }
```

- `yaw` (degrees): turn the model so its visor faces forward.
- `pitch` (degrees), `scale` (multiplier), `offset` ([right, up, forward] in
  metres): optional fine-tuning.

The model is scaled to the avatar's head automatically and treated as a solid
shell (the head is hidden inside it).

28 of the 30 helmets in the catalog have a model here, generated locally from
the product photos with TripoSR (`Desktop\bikergang-img2mesh\helmets.py`, then
`place_helmets.py`). The placement step bakes the forward rotation into each
file (so index entries are plain slugs) and finishes the model: it smooths the
surface, removes colour speckle, and mirrors the paint from the photographed
side onto the far side, since a helmet is left-right symmetric.

Two helmets are deliberately NOT here because their generated models did not
hold up (see `EXCLUDE` in `place_helmets.py`); they use the built-in helmet:
`kriega-vector-open-face-helmet` (broken geometry) and
`sidi-vector-urban-helmet` (its photo is a rear view, so there is no real front).

The back of each helmet is still the generator's guess. Open-face helmets keep
the avatar's face visible in the opening; closed helmets hide the head inside.

## Boots

A boot model is also rigid: a model of ONE boot (toe toward +Z, sole on y = 0),
with no skeleton. It is scaled to the avatar's foot and attached to each foot
bone, mirrored for the right foot, and replaces the template boot for that
product. Use `{ "slug": "...", "yaw": 180 }` if a model points backwards.

Five boots have models (a trial), generated with `boots.py` and finished with
`refine_boots.py` (smoothing, de-speckle). It only works when
the two boots do not touch in the product photo, because it has to isolate one
boot first; most footwear photos show an overlapping pair and are skipped.

## Trousers

A generated trouser model has no skeleton either, but unlike a helmet it must
bend. So the fitting room fits and skins it at load time
(`src/components/gear/soft.ts`): it scales the model onto the avatar's legs,
drapes the cloth onto the real leg surface (snug at the waist so it sits under a
jacket), and copies skin weights from the body beneath, binding the trousers to
the body's own skeleton. Optional index fields: `scale`, `offset`, and `slack`
(metres of clearance the legs keep; default 0.028).

All six riding trousers have models, generated with `trousers.py`. This works
because legs barely move in the fitting room's poses. It is NOT a route for
jackets: sleeves that touch the torso in the photo would get torso weights.

## Compression

The generated models here are Draco-compressed (about 6 MB for all of them,
down from 56 MB). The fitting room decodes them with three.js's own decoder,
served from `public/draco/`. After regenerating or adding generated models, run
`node Desktop\bikergang-img2mesh\compress_wear.cjs <this folder>`; it skips files
that are already compressed. Draco files and plain `.glb` files both load.

Protection is still built procedurally and doesn't use this folder.
