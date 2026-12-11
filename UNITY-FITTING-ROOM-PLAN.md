# Unity WebGL Fitting Room — Full Rebuild Plan

Scoping document for replacing the React/Three.js fitting room with a Unity WebGL
build embedded in the existing React Router storefront. Written after a working
Unity POC (avatar + jacket imported from the same GLBs, rendered natively).

---

## 1. Architecture

```
React Router SPA (unchanged storefront)
└── /fitting-room route
    └── <UnityFittingRoom/> React component
        ├── lazy-loads the Unity WebGL loader (.loader.js)
        ├── mounts a <canvas>
        └── JS ↔ C# bridge:
             React → Unity:  SendMessage("Bridge","SetOutfit", json)
             Unity → React:  jslib callback → window.postMessage
```

- The Unity build is a **separate artifact** (a `Build/` folder: `.wasm`, `.data`,
  `.framework.js`, `.loader.js`) served as static files. It boots in its own
  `<canvas>`; it does **not** share code or state with React — everything crosses
  the bridge as serialized messages.
- Everything else in the storefront (shop, cart, product pages) stays as-is.

## 2. What has to be rebuilt in C# (nothing ports from the TS)

Every bit of `AvatarModel.tsx` / `FittingRoom.tsx` logic is re-authored:

| Current (Three.js / TS) | Unity (C#) equivalent |
|---|---|
| `useGLTF` + glTFast import | glTFast runtime load or pre-imported prefabs |
| Shared-skeleton garment driving | `SkinnedMeshRenderer.bones` re-bind to the avatar's skeleton |
| `aHide`/`aBase` skin-hiding shader patch | Shader Graph / custom shader with a hide mask, or per-material renderer toggles |
| `morph_chest/waist/hips` morphs | `SkinnedMeshRenderer.SetBlendShapeWeight` |
| `driveFigure` pose angles | C# pose controller (or Animator + Mixamo clips) |
| photo-on-template keying/projection | **Not needed** — use the garments' native PBR materials |
| MediaPipe webcam measurement | MediaPipe Unity plugin, or keep measurement in React and pass numbers over the bridge |
| Outfit scoring / fit logic | Port to C#, or keep in React and send results in |
| Tailwind UI panels | Keep in React (HTML overlay), drive Unity via the bridge |

**Recommendation:** keep all UI, scoring, and measurement in React; let Unity be
*only* the 3D viewport. Minimizes C# surface and keeps your existing logic.

## 3. Phased effort (one developer, rough)

| Phase | Work | Estimate |
|---|---|---|
| 0 | Spike: WebGL build boots in the React route, bridge round-trips one message | 3–5 days |
| 1 | Scene: all 4 garments + avatar, native materials, lighting, orbit camera, skin material | 1–2 weeks |
| 2 | Fitting logic in C#: morphs, pose, skin-hiding, outfit assembly, per-product + colour selection | 2–3 weeks |
| 3 | React ↔ Unity bridge: outfit/colour/pose in, ready/score events out | ~1 week |
| 4 | WebGL build pipeline + embed: lazy-load, Brotli, hosting, loading UX | 1–1.5 weeks |
| 5 | Optimization + **mobile strategy** (see risks) | 1–2 weeks |
| 6 | QA, cross-browser, polish | 1 week |

**Total: ~7–11 weeks** of focused work — *excluding* commissioning properly
fitted/rigged garment assets (the only way to get true zero-clip + Cloth), which
is separate time/money.

## 4. The honest risks — read before committing

1. **Mobile web is the dealbreaker.** Unity officially **does not support mobile
   browsers** for WebGL. On phones it frequently runs out of memory, fails to
   boot, or performs badly. For a motorcycle-gear store with heavy mobile
   shopping traffic, that means you'd **keep the Three.js fitting room for mobile
   and run Unity only on desktop — maintaining two implementations.**
2. **Download size + first load.** A trimmed Unity WebGL build is ~**8–20 MB**
   (Brotli-compressed) plus your garment assets, booting in **several seconds**.
   That's heavy for a storefront where bounce rate matters, and worse on slow
   connections.
3. **"Made with Unity" splash.** Unity **Personal** (the free license we just
   activated) **forces a Unity splash screen** on load. Removing it requires a
   Unity Pro/Plus seat (paid) or being under the revenue threshold *and* Unity
   still requires the splash on Personal. A branded splash on your fitting room
   is the default.
4. **Build/ops overhead.** A second toolchain (Unity Editor, C#, WebGL build
   step) in your CI and repo, separate from the Vite/React pipeline.
5. **Still needs authored garments** for perfect fit/Cloth — Unity doesn't remove
   that asset requirement, it just renders what you give it better.

## 5. The cheaper 80% alternative (worth doing first)

The POC's big visual win was the jacket's **native PBR material** (clean, no
mottling). But **Three.js already has that same GLB material** — our mottling only
came from the photo-on-template path used for catalog products *without* a
dedicated 3D model. For the 4 real garment GLBs we could simply **use their native
materials in Three.js** (skip the photo projection for those), capturing most of
Unity's fidelity advantage for ~1–2 days of work and **zero** rebuild, WebGL
weight, mobile problem, or splash screen.

Reserve the full Unity rebuild for if/when the fitting room becomes a desktop-first
flagship feature with a budget for authored garments.

## 6. Recommended decision gate

- **Do the full Unity WebGL rebuild** only if: desktop is your primary fitting-room
  audience, a multi-MB load + Unity splash are acceptable, and you'll fund authored
  garments. Budget ~2–3 months + assets.
- **Otherwise**, take the cheap native-material win in Three.js now, and revisit
  Unity later.
