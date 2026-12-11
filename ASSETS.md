# Web Asset Scouting Log — STEEL MONEY

Research log for externally-sourced 3D assets that could be integrated later.
**Nothing here is wired into the game.** Candidates live in `public/assets/web/<category>/`
under their original (Poly Pizza CDN) filenames; this log is the map from those
UUID filenames back to titled, licensed source models.

- Scout date: 2026-12-10
- Rules applied: CC0 / CC-BY / public domain only, verified per-asset on the
  source page. No Sketchfab downloads with unclear terms, no ripped game models.
- Downloaded: **6 files, 867,080 bytes total (~847 KiB)** — 2 cars, 2 people, 2 props.
  Largest single file 493,196 bytes. Everything is well under the ~15 MB budget.
- Follow-up (same day): + Quaternius Sports Car (§7) and two static bakes of the
  rigged Man (§8–§9, via `tools/blender/bake_man.py`) → **9 files, 1,266,556 bytes
  total** in `public/assets/web/`. Largest single file still 493,196 bytes (rigged source).
- Follow-up (2026-12-11): + 6 CC0 crash/thud/glass recordings in `public/assets/web/audio/`
  (305,200 bytes) and their trimmed cuts in `public/assets/audio/` (113,110 bytes, §10),
  wired into `src/audio/audioEngine.js`. **§10 is wired in; §§1–9 mostly are not.**
- Inspection method per file: (1) parsed the GLB JSON chunk with Python `struct`
  (node/mesh/material/texture/skin/animation counts, primitive triangle counts,
  accessor bounding boxes); (2) imported headless with Blender 5.3.1
  (`/snap/bin/blender -b --factory-startup`) for authoritative world-space
  bounding boxes, object lists and material names; (3) rendered Workbench
  previews and viewed them to judge silhouette/pose. Preview PNGs were scratch
  inspection aids in `/tmp/opencode/previews/` and are **not** in the repo.
- All 6 files are self-contained GLB (embedded textures, no external files) and
  load directly with the three.js `GLTFLoader` already used in `src/three/crowd.js`.

## Summary

| # | Asset (Poly Pizza) | File in repo | License | Size | Verdict |
|---|---|---|---|---|---|
| 1 | "Car" by Quaternius (`Cz6yDaUcM9`) — sedan | `public/assets/web/cars/59a67a6c-490e-472e-bae6-5a4d2541f1c7.glb` | CC0 1.0 | 164,752 B | **Best external car.** One background wreck only; not a player-car body. |
| 2 | "Car" by Poly by Google (`75h3mi6uHuC`) | `public/assets/web/cars/0455317d-26c3-40cd-8a7d-de547ffdb9df.glb` | CC-BY 3.0 | 40,460 B | Static wreck prop at best. Overscaled ×~20, merged wheels, attribution required. |
| 3 | "Man" by Quaternius (`HMnuH5geEG`) | `public/assets/web/crowd/3746be88-6799-4817-929b-6bc067c47caa.glb` | CC0 1.0 | 493,196 B | **Best-looking crowd figure, but SKINNED + animated.** Usable only after baking a pose to static in Blender. |
| 4 | "Human V1" by Mike Chatterton (`6bpeYfAwKUp`) | `public/assets/web/crowd/8fb23ddc-3c78-4106-91ea-f5c3deb04245.glb` | CC-BY 3.0 | 73,448 B | **Best drop-in crowd person.** Static, recolorable materials; needs uniform rescale. |
| 5 | "Wheels Stack" by Quaternius (`o1MJrkMUPN`) | `public/assets/web/props/a6ce9805-6de2-48e9-b435-69677938e011.glb` | CC0 1.0 | 69,320 B | **Top prop.** Direct upgrade of the procedural `tireStack()`; scale ×~1.7. |
| 6 | "Traffic Barrier" by Quaternius (`cM3aJPU9NS`) | `public/assets/web/props/bb0861ab-63dd-4f72-8697-f75b8a2e3d93.glb` | CC0 1.0 | 25,904 B | Good cheap prop (A-frame barrier). New placement needed; 364 tris. |
| 7 | "Sports Car" by Quaternius (`OyqKvX9xNh`) | `public/assets/web/cars/e6410e19-a88f-4158-bc91-c19fccf85028.glb` | CC0 1.0 | 171,300 B | Second wreck silhouette (orange wedge coupe). Same merged-body caveats as #1; not a player body. |
| 8 | "Man" by Quaternius — **baked static, clapping** (from #3) | `public/assets/web/crowd/man_clapping_static.glb` | CC0 1.0 (source) | 114,168 B | **Drop-in crowd figure** for front rows. 1,851 tris, no skin/anims, normalized to 1.70 m. |
| 9 | "Man" by Quaternius — **baked static, idle** (from #3) | `public/assets/web/crowd/man_idle_static.glb` | CC0 1.0 (source) | 114,008 B | Drop-in neutral standing figure (marshal/crew/stand filler). 1,851 tris, normalized to 1.70 m. |

License verification: each Poly Pizza model page was fetched and shows the
license badge/link quoted below (CC0 pages say "Public Domain (CC0)" linking
`https://creativecommons.org/publicdomain/zero/1.0/`; CC-BY pages say
"Creative Commons Attribution" linking `https://creativecommons.org/licenses/by/3.0/`).

---

## 1. "Car" — Quaternius (sedan) · `public/assets/web/cars/`

- **Source page:** https://poly.pizza/m/Cz6yDaUcM9 (title "Car", tags #Sedan #Car, Aug 15 2021)
- **Direct file:** https://static.poly.pizza/59a67a6c-490e-472e-bae6-5a4d2541f1c7.glb
- **Local file:** `public/assets/web/cars/59a67a6c-490e-472e-bae6-5a4d2541f1c7.glb`
- **License:** CC0 1.0 Universal — https://creativecommons.org/publicdomain/zero/1.0/
  Attribution **not required**. Courtesy credit if listed: `"Car" by Quaternius, https://poly.pizza/m/Cz6yDaUcM9 (CC0)`
- **Format:** GLB (glTF 2.0, generator `obj2gltf`), no textures, no skins, no animations
- **Size:** 164,752 bytes (~161 KiB) · SHA-256 `bf00f2f0386a25aa310abc0424d22586e46a59ee6c737e6b375c97c9f01bd462`
- **Polycount:** 2,954 triangles total (body 1,274; rear wheels 840; front wheels 420 ×2)
- **Structure (GLB JSON):** 4 nodes / 4 meshes / 6 materials / 0 textures / 0 skins / 0 animations
  - `NormalCar1_Cube.012` — whole body shell incl. glass, bumpers, lights (one mesh)
  - `NormalCar1_BackWheels_Cube.011` — **both rear wheels + axle merged into one mesh**
  - `NormalCar1_FrontLeftWheel_Cube.007`, `NormalCar1_FrontRightWheel_Cube.008` — separate front wheels
  - Materials: `Blue` (paint), `Windows`, `Black`, `Grey`, `Headlights`, `TailLights` — flat colours, no maps
- **Scale/bbox (Blender world):** 1.807 m wide × 4.221 m long × 1.177 m tall, ground at z≈0.
  Near-perfect real-world scale: at ×0.98 it almost exactly matches the game's
  Compact Hatch body (`src/core/parts.js`: 4.15 × 1.78 m); at ×1.11 it matches
  Muscle Coupe width/length (4.7 × 1.95 m).
- **Orientation:** front wheels are at glTF **+Z** (accessor z +1.02…+1.37; rear at −Z).
  The game convention is front = −Z (`carMesh.js`), so rotate π about Y if it must
  match, or just yaw it to taste for a static wreck.
- **What it's good for:** **exactly one background AI wreck** — replace one of the
  three `buildCarMesh` wrecks parked in `arenaScene.js` (lines ~119–126) with a
  recognisable sedan silhouette. Paint is a single flat `Blue` material, trivial
  to recolour; separate front wheels could even be hidden/swapped.
- **Problems:**
  - Body is **one merged mesh** — no hood/door/bumper pivots, so
    `applyDamageVisual()` (`carMesh.js`) cannot work on it. Not a player-car body
    unless the damage system is sacrificed for that one body.
  - Wheels are undersized: Ø0.52 m vs game tires Ø0.74–0.86 m (`TIRES` radius
    .37–.43). Reads toy-like in close-up; fine at arena distance.
  - Rear wheels are one merged mesh (can't spin independently), and all four
    objects have their origin at the world origin with geometry baked in place —
    spinning a wheel needs an origin reset in Blender first.
- **Verdict:** Adopt candidate for a single scenery wreck. Procedural remains
  better for every drivable car.

## 2. "Car" — Poly by Google · `public/assets/web/cars/`

- **Source page:** https://poly.pizza/m/75h3mi6uHuC (title "Car", Oct 11 2017)
- **Direct file:** https://static.poly.pizza/0455317d-26c3-40cd-8a7d-de547ffdb9df.glb
- **Local file:** `public/assets/web/cars/0455317d-26c3-40cd-8a7d-de547ffdb9df.glb`
- **License:** CC-BY 3.0 — https://creativecommons.org/licenses/by/3.0/
- **Required attribution (exact line for in-game credits):**
  `"Car" by Poly by Google, https://poly.pizza/m/75h3mi6uHuC, licensed CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)`
- **Format:** GLB (glTF 2.0, generator `obj2gltf`), 1 embedded 256×256 PNG atlas
  (936-byte flat colour-swatch texture: light blue / blue / white / grey / dark / orange)
- **Size:** 40,460 bytes (~40 KiB) · SHA-256 `adb3cd808e6c31f3dd895a081864abdcadd3689d769f276cc13f35388f07c380`
- **Polycount:** 2,050 triangles
- **Structure:** 1 node (`Car`) / 1 mesh (`Car_1`) / 1 material (`Mat`, textured) /
  0 skins / 0 animations. Wheels, windows, lights are all merged into the single
  mesh and painted into the atlas.
- **Scale/bbox (Blender world):** 45.504 × 89.113 × 32.327 units — **~20× overscaled**
  with non-standard proportions (width/length 0.51 vs ~0.42 for a real car).
  Uniform ×~0.05 gives a 4.45 m chunky hatch/wagon ~2.27 m wide, 1.6 m tall.
  Ground at z=0, roughly centred in X/Y. Headlight end sits at glTF +Z in the
  Blender preview (verify visually in three.js before relying on it).
- **What it's good for:** distant static wreck/prop only, if the parent likes the
  Google-Poly chunky silhouette.
- **Problems:** merged single mesh (no separate wheels/doors, no paint swap —
  one textured material; recolouring means editing the atlas), huge non-standard
  scale + portly proportions, and it carries a CC-BY attribution duty that the
  Quaternius sedan (asset #1) does not. On every integration axis it loses to #1.
- **Verdict:** Weak candidate. Keep downloaded for comparison; do not adopt over #1.

## 3. "Man" — Quaternius · `public/assets/web/crowd/` ⚠️ RIGGED/SKINNED

- **Source page:** https://poly.pizza/m/HMnuH5geEG (title "Man", category People & Characters / Animated, Aug 24 2021)
- **Direct file:** https://static.poly.pizza/3746be88-6799-4817-929b-6bc067c47caa.glb
- **Local file:** `public/assets/web/crowd/3746be88-6799-4817-929b-6bc067c47caa.glb`
- **License:** CC0 1.0 Universal — https://creativecommons.org/publicdomain/zero/1.0/
  Attribution **not required**. Courtesy credit: `"Man" by Quaternius, https://poly.pizza/m/HMnuH5geEG (CC0)`
- **Format:** GLB (glTF 2.0, generator `FBX2glTF v0.9.7`), no textures
- **Size:** 493,196 bytes (~482 KiB — the largest download; mostly animation data) ·
  SHA-256 `dad8fa3ca2bc7760892f9ff47f544941179e50acb2aa772cf9f035154a37fc58`
- **Polycount:** 1,852 triangles, 3,967 vertices, 1 skinned mesh (`BaseHuman`)
- **Structure:** 45 nodes (full humanoid bone hierarchy incl. fingers/feet/poles) /
  1 mesh / 6 flat materials (`Shirt`, `Skin`, `Pants`, `Eyes`, `Socks`, `Hair`) /
  **1 skin** / **11 animations**: `Man_Clapping`, `Man_Death`, `Man_Idle`, `Man_Jump`,
  `Man_Punch`, `Man_Run`, `Man_RunningJump`, `Man_Sitting`, `Man_Standing`,
  `Man_SwordSlash`, `Man_Walk`.
- **Scale/bbox:** non-standard FBX centi-scale. Raw accessor coords span only
  0.052 × 0.048; the armature/mesh nodes carry scale ×100. Blender's evaluated
  (skinned) bind pose measures **1.806 × 1.433 × 4.809 m** — i.e. the figure is
  ~4.7–4.8 units tall and needs a uniform **×~0.36** to reach ~1.7 m. In three.js,
  measure with `Box3.setFromObject` after load rather than trusting nominal units.
  (Blender's importer also spawns an extra `Icosphere` helper object that is **not**
  in the GLB node list — importer artifact; delete it if you see it in Blender.)
- **What it's good for:** visually the best crowd figure found — a Blender render
  of the `Man_Clapping` pose shows a properly proportioned, haired/shoed figure
  mid-applause, ideal for front-row grandstand fans **if baked to a static mesh**.
  Conversion path: import in Blender → assign `Man_Clapping` (or `Man_Idle`) action
  → pose at a chosen frame → apply the Armature modifier → delete armature →
  scale ×0.36 → export GLB. The baked result drops the skin/animations (and most
  of the 493 KB) and then fits the existing static-clone + bob design in
  `src/three/crowd.js`.
- **Problems:** **skinned rig — cannot be used as-is** under the project's
  static-clone crowd approach; playing 11 animations on 100+ skinned figures
  would need a crowd/animation rewrite and per-figure skinning cost. Non-standard
  ×100 scale needs correction. One fixed character/pose per bake.
- **Verdict:** Highest visual ceiling, highest integration cost. **The bake has
  now been done** — static clapping/idle derivatives are §8–§9 below
  (`tools/blender/bake_man.py`); this rigged original is kept as the source.

## 4. "Human V1" — Mike Chatterton · `public/assets/web/crowd/`

- **Source page:** https://poly.pizza/m/6bpeYfAwKUp (title "Human V1", Mar 2 2018,
  author description: "A simple low poly human, made in blender")
- **Direct file:** https://static.poly.pizza/8fb23ddc-3c78-4106-91ea-f5c3deb04245.glb
- **Local file:** `public/assets/web/crowd/8fb23ddc-3c78-4106-91ea-f5c3deb04245.glb`
- **License:** CC-BY 3.0 — https://creativecommons.org/licenses/by/3.0/
- **Required attribution (exact line for in-game credits):**
  `"Human V1" by Mike Chatterton, https://poly.pizza/m/6bpeYfAwKUp, licensed CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)`
- **Format:** GLB (glTF 2.0, generator `obj2gltf`), no textures
- **Size:** 73,448 bytes (~72 KiB) · SHA-256 `bec0c98a37b0f6c6d329d702d8cfd8e8fa07d5200ed2051a9806ea18e61300dc`
- **Polycount:** 1,298 triangles
- **Structure:** 1 node / 1 mesh (`Cube_Cube.003`) / 3 flat materials
  (`Skin.001`, `Shirt`, `Pants`) / **0 skins / 0 animations** — fully static.
- **Scale/bbox (Blender world):** 4.069 × 1.863 × 11.767 units (X width incl. arms
  at sides × Y depth × Z height), feet at z≈0. Author modelled ~6.7× human size:
  uniform **×~0.145** gives a 1.7 m figure (0.59 m wide, 0.27 m deep). Faces glTF
  +Z (chest toward −Y in Blender preview), matching the grandstand's facing.
- **What it's good for:** **drop-in crowd person** — a handful of standalone
  figures (gate marshal, paddock crew by the garage/ramp), or cloned into the
  stands. The three separate materials make per-clone recolouring easy
  (shirt/pants/skin), which mitigates the single-pose cloning problem.
- **Problems:** one neutral arms-down pose and a faceless head (no hair/eyes);
  very long thin limbs read spindly up close. Needs the ×0.145 rescale applied
  once (or at load). Heavier per figure than a chunk of the existing procedural
  crowd (1,298 tris × 144 figures ≈ 187k tris if used for the whole stand —
  trivial for modern GPUs, but pointless vs the existing chunk, see verdict).
- **Verdict:** Best **drop-in** crowd asset. For the mass grandstand, the existing
  procedural chunk (`public/assets/crowd/crowd_chunk.glb`, 48 varied figures/chunk from
  `tools/blender/make_crowd.py`) is still better; use this for foreground figures.

## 5. "Wheels Stack" — Quaternius · `public/assets/web/props/`

- **Source page:** https://poly.pizza/m/o1MJrkMUPN (title "Wheels Stack", Mar 17 2024)
- **Direct file:** https://static.poly.pizza/a6ce9805-6de2-48e9-b435-69677938e011.glb
- **Local file:** `public/assets/web/props/a6ce9805-6de2-48e9-b435-69677938e011.glb`
- **License:** CC0 1.0 Universal — https://creativecommons.org/publicdomain/zero/1.0/
  Attribution **not required**. Courtesy credit: `"Wheels Stack" by Quaternius, https://poly.pizza/m/o1MJrkMUPN (CC0)`
- **Format:** GLB (glTF 2.0, generator `FBX2glTF v0.9.7`), 1 embedded 512×512 PNG
  (`Zombie_Atlas.png`, 6,256-byte flat colour-swatch atlas shared across Quaternius props)
- **Size:** 69,320 bytes (~68 KiB) · SHA-256 `fb51f837aed438f6e179835cda457be46e3146e51f81a2b03429b69915e9f551`
- **Polycount:** 1,824 triangles (3 stacked tires with tread ridges, slightly offset rotations)
- **Structure:** 2 nodes (`RootNode` → `Wheels_Stack`, node scale ×100) / 1 mesh /
  1 material (`Atlas.044`) / 0 skins / 0 animations
- **Scale/bbox (Blender world, node scale applied):** 0.658 × 0.572 × 0.611 m,
  ground at z=0. About half the size of the game's procedural tire stacks
  (torus Ø~1.2 m, 3-high ≈ 1.0 m in `arenaScene.js` `tireStack()`): uniform
  **×~1.7** matches them (Ø~1.12 m, 1.04 m tall).
- **What it's good for:** **direct 1:1 replacement/upgrade of `tireStack()`** —
  same placement code paths, better silhouette (treaded tires vs smooth torus),
  grungy atlas colours suit the mud-ring night arena.
- **Problems:** colours are baked into a shared atlas crop — recolouring means
  editing the atlas region or overriding the material wholesale. 1,824 tris is
  ~5× a single procedural torus (~324 tris) but trivial in absolute terms for
  ~15 stacks. Raw accessor coords are ×100 tiny; rely on node scale / Blender
  world size, and bake the ×1.7 into the mesh or the placement transform.
- **Verdict:** Top prop. Cheapest meaningful visual upgrade found.

## 6. "Traffic Barrier" — Quaternius · `public/assets/web/props/`

- **Source page:** https://poly.pizza/m/cM3aJPU9NS (title "Traffic Barrier", Mar 17 2024;
  a second same-title CC0 entry exists at `nugx3heueH`, 43,984 B — not downloaded)
- **Direct file:** https://static.poly.pizza/bb0861ab-63dd-4f72-8697-f75b8a2e3d93.glb
- **Local file:** `public/assets/web/props/bb0861ab-63dd-4f72-8697-f75b8a2e3d93.glb`
- **License:** CC0 1.0 Universal — https://creativecommons.org/publicdomain/zero/1.0/
  Attribution **not required**. Courtesy credit: `"Traffic Barrier" by Quaternius, https://poly.pizza/m/cM3aJPU9NS (CC0)`
- **Format:** GLB (glTF 2.0, generator `FBX2glTF v0.9.7`), 1 embedded 512×512 PNG
  (`Zombie_Atlas.png` flat swatch atlas, as #5)
- **Size:** 25,904 bytes (~25 KiB) · SHA-256 `51a0323aedbbb9b2eef7d67d7a55d4a03d271a787b7f7b9b4114fea000450bc0`
- **Polycount:** 364 triangles
- **Structure:** 2 nodes (`RootNode` → `TrafficBarrier_2`, node scale ×100) / 1 mesh /
  1 material (`Atlas.047`) / 0 skins / 0 animations
- **Scale/bbox (Blender world):** 1.555 m long × 0.78 m deep × 0.802 m tall,
  ground at z≈0 — true real-world metres, no rescale needed. A-frame roadwork
  barrier (two trestle ends + top plank).
- **What it's good for:** standalone arena dressing — garage doorway, ramp-side
  markers, pit-lane edging — ideally as one `InstancedMesh` (1 draw call for many).
  At 364 tris it can be scattered freely.
- **Problems:** single 1.55 m unit vs the game's 6 m physics barrier segments
  (`barrierRun()` in `arenaScene.js`, boxes matched to cannon-es walls) — it
  cannot replace those without an InstancedMesh line-up of ~4× the length-wise
  count, and it has no physics of its own. Atlas colours are baked (as #5).
- **Verdict:** Strong second prop. Adopt as dressing, not as the arena wall.

---

## 7. "Sports Car" — Quaternius · `public/assets/web/cars/` (follow-up download)

- **Source page:** https://poly.pizza/m/OyqKvX9xNh (title "Sports Car", tags #Car #Vehicle, Aug 15 2021;
  CC0 badge re-verified on the page before downloading. Also listed in the CC0
  Cars Bundle https://poly.pizza/bundle/Cars-Bundle-FE5IWe6OMk)
- **Direct file:** https://static.poly.pizza/e6410e19-a88f-4158-bc91-c19fccf85028.glb
- **Local file:** `public/assets/web/cars/e6410e19-a88f-4158-bc91-c19fccf85028.glb`
- **License:** CC0 1.0 Universal — https://creativecommons.org/publicdomain/zero/1.0/
  Attribution **not required**. Courtesy credit if listed: `"Sports Car" by Quaternius, https://poly.pizza/m/OyqKvX9xNh (CC0)`
- **Format:** GLB (glTF 2.0, generator `obj2gltf`), no textures, no skins, no animations
- **Size:** 171,300 bytes (~167 KiB, matches the scout HEAD exactly) ·
  SHA-256 `2878182e9a17b809d45b0a184f51560eab755b2d7e3058bf02acbd5fcd0ca78b`
- **Polycount:** 3,066 triangles total (body 1,386; rear wheels 840; front wheels 420 ×2)
- **Structure (GLB JSON):** 4 nodes / 4 meshes / 7 materials / 0 textures / 0 skins / 0 animations
  - `SportsCar_Cube.005` — whole body shell incl. glass, lights, decklid (one mesh, 6 materials)
  - `SportsCar_BackWheels_Cylinder.004` — **both rear wheels + axle merged into one mesh**
  - `SportsCar_FrontLeftWheel_Cylinder.013`, `SportsCar_FrontRightWheel_Cylinder.014` — separate front wheels
  - Materials: `Orange` + `DarkOrange` (two-tone paint), `Windows`, `Grey`, `Headlights`, `TailLights`, `Black` — flat colours, no maps
- **Scale/bbox (Blender world):** 1.805 m wide × 3.969 m long × 1.155 m tall.
  Ground at z = −0.01 (wheels sit 1 cm under — lift 0.01 on placement).
  Shorter and lower than the sedan #1 (4.221 × 1.177 m): native size sits
  between the game's Compact (4.15 × 1.78) and Muscle (4.7 × 1.95) bodies, so
  ×~1.1 roughly matches Muscle length at ×~1.08 width. **Preview render**
  (inspected): orange wedge coupe with a long sloped hood, big black glasshouse
  and a short ducktail rear deck; wheels visibly undersized (Ø0.52 m).
- **Orientation:** front wheels are at glTF **+Z** (accessor z +1.02…+1.36; rear
  wheels at −Z), same as sedan #1 — opposite the game's front = −Z convention,
  so rotate π about Y if it must match.
- **What it's good for:**
  - **(a) Extra scenery wreck — yes.** A second, visually distinct wreck
    silhouette (low orange wedge vs the blue sedan #1) for the outside-ring
    props in `arenaScene.js`. Recolour via its two flat paint materials
    (`Orange` + `DarkOrange` — recolour both), no texture work needed.
  - **(b) Player-body candidate — no.** The body is **one merged mesh**: no
    hood/trunk/door/bumper sub-objects or pivots, so `applyDamageVisual()`
    (`src/three/carMesh.js`) cannot bend panels, and stock bumpers/cages/number
    plates cannot be swapped in. Rear wheels are merged and every object's
    origin sits at the world origin (geometry baked in place), so even wheel
    spin needs an origin-reset pass in Blender. Same structural verdict as #1.
- **Problems:** merged body (above); undersized Ø0.52 m wheels vs game tires
  Ø0.74–0.86 m; 1 cm of wheel below ground; front at +Z (above).
- **Verdict:** Worth keeping as the second scenery-wreck candidate. Procedural
  still wins for every drivable body.

## 8. "Man" — Quaternius, baked static (clapping) · `public/assets/web/crowd/`

Derivative of asset #3 (rigged source kept unchanged at
`public/assets/web/crowd/3746be88-6799-4817-929b-6bc067c47caa.glb`).

- **Source:** https://poly.pizza/m/HMnuH5geEG — `"Man" by Quaternius` (CC0)
- **Local file:** `public/assets/web/crowd/man_clapping_static.glb`
- **License:** CC0 1.0 Universal (source license) — https://creativecommons.org/publicdomain/zero/1.0/
  Attribution **not required**. Courtesy credit: `"Man" by Quaternius, https://poly.pizza/m/HMnuH5geEG (CC0)`
- **Bake method:** `tools/blender/bake_man.py` (Blender 5.3.1 headless):
  import source GLB → assign action `HumanArmature|Man_Clapping` → pose at
  frame **16 of 0..40 (~40% through, mid-clap)** → `modifier_apply` on the
  Armature modifier (succeeded first try; evaluated-depsgraph fallback in the
  script unused) → delete armature/empties/all actions → normalize in world
  space → export GLB (`export_animations=False`, yup).
  Re-running the script reproduces both baked files (§8–§9).
- **Scale normalization applied:** posed height 4.702 m (×100 FBX units) →
  uniform **×0.3616** to **1.70 m**, feet (min z) shifted to 0, x/y bbox
  centred on origin, object transform reset to identity (no node scale left).
  Final glTF bbox: min (−0.245, 0, −0.409) max (0.245, 1.7, 0.409) —
  0.491 wide × 1.7 tall × 0.818 deep (arms reach forward, toward glTF +Z,
  matching the grandstand's facing direction).
- **Format/output verified (GLB JSON re-parsed after export):** GLB, generator
  `Khronos glTF Blender I/O v5.3.43`; **1 node / 1 mesh / 6 materials /
  0 textures / skins = 0 / animations = 0**; 1,851 triangles (3,967 verts —
  same as the rigged source mesh); materials preserved by name:
  `Shirt`, `Skin`, `Pants`, `Eyes`, `Socks`, `Hair`.
  Binary-chunk hash differs from the idle bake (§9), confirming distinct poses.
- **Size:** 114,168 bytes (~112 KiB — 493,196-byte rigged source minus its
  animation/accessor bulk) · SHA-256 `2f04257b6817397272c76ebaceb434b9d7672350b7a2e93de93c014a886b6901`
- **Preview check:** Workbench render of the exported file inspected — figure
  intact, both arms raised mid-clap (hands just apart, cheering read),
  feet flat on the ground plane, proportions sane.
- **Verdict:** Drop-in front-row crowd figure for the existing static-clone +
  bob design in `src/three/crowd.js` — no conversion left to do, no rescale
  needed at load. Recolour per clone via the 6 named materials if variety is
  wanted. Heavier per figure than Human V1 (#4: 1,298 tris) — use where the
  added face/hair detail is visible (front row), not for all 144 stand figures.

## 9. "Man" — Quaternius, baked static (idle) · `public/assets/web/crowd/`

Same source, license and bake pipeline as §8 (`tools/blender/bake_man.py`),
pose `HumanArmature|Man_Idle`.

- **Source:** https://poly.pizza/m/HMnuH5geEG — `"Man" by Quaternius` (CC0)
- **Local file:** `public/assets/web/crowd/man_idle_static.glb`
- **License:** CC0 1.0 Universal (source license) — https://creativecommons.org/publicdomain/zero/1.0/
  Attribution **not required**. Courtesy credit: `"Man" by Quaternius, https://poly.pizza/m/HMnuH5geEG (CC0)`
- **Bake specifics:** action `HumanArmature|Man_Idle` frames **0..100 → frame 40
  (~40%)**; `modifier_apply` OK; posed height 4.843 m → uniform **×0.3510** to
  **1.70 m**, feet at 0, x/y centred, identity transform.
  Final glTF bbox: 0.496 wide × 1.7 tall × 0.29 deep.
- **Output verified (GLB JSON):** 1 node / 1 mesh / 6 materials (same names as
  §8) / **skins = 0 / animations = 0**; 1,851 triangles.
- **Size:** 114,008 bytes (~111 KiB) · SHA-256 `903c3bbf6a56ace810e6c822f369d493da432d6f16fd026cd660454af0b9a69a`
- **Preview check:** inspected render — neutral standing pose, arms at sides,
  head turned slightly, feet grounded, proportions sane.
- **Verdict:** Drop-in neutral figure for marshal/crew foreground slots or
  stand filler where Human V1 (#4, faceless) looks too plain up close.

---

## Considered but NOT downloaded

Sizes below are HEAD requests on the direct URLs (no file downloaded for these).

| Asset | License | Size | Why not downloaded |
|---|---|---|---|
| Khronos "Car Concept" — https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept (`CarConcept.glb` CC-BY 4.0, Eric Chadwick / Khronos) | CC-BY 4.0 | 10,268,996 B served (repo blob lists 17,170,396 B) | **Over the 5 MB reject limit either way.** Realistic-materials showcase (clearcoat/transmission/iridescence, material variants, emissive) with Khronos/3D-Commerce logos baked in — wrong content for a derby car even before size/ext. support. |
| Khronos "Toy Car" — https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ToyCar (`ToyCar.glb`, Guido Odendahl/Eric Chadwick) | CC0 | 5,422,412 B | **Over 5 MB → rejected per rules.** Also a materials demo: toy car on a fabric-covered base with 8 sample cameras in the file. Not a derby car. |
| Quaternius "Sports Car" — https://poly.pizza/m/OyqKvX9xNh (in the CC0 Cars Bundle https://poly.pizza/bundle/Cars-Bundle-FE5IWe6OMk) | CC0 | 171,300 B (`e6410e19-a88f-4158-bc91-c19fccf85028.glb`) | **Now downloaded in the follow-up — see §7 below.** (Duplicate same-title entries `1mkmFkAz5v`, `Gzj704DXdr` also exist.) |
| Quaternius Ultimate Animated Character Pack — https://quaternius.com/packs/ultimatedanimatedcharacter (52 characters) | CC0 | 48.4 MB zip (OpenGameArt mirror) | **Rejected: size + fully rigged/skinned** (per-character skeletons, FBX/OBJ/Blend — would need conversion and an animation system). Asset #3 is this family's single-character GLB slice. |
| Kenney "Car Kit" 3.1 — https://kenney.nl/assets/car-kit (zip: `kenney_car-kit_3.1.zip`; mirror https://opengameart.org/content/car-kit) | CC0 | 4,814,237 B | 45-model **pack zip** (FBX/OBJ/glTF inside) — one file but a conversion/extraction project. Rounded "oopi" cartoon cars clash with the boxy derby fleet. Most interesting part is its **debris set** (tire/bumper/door/spoiler debris for exploding vehicles) — revisit only if a debris-litter system is ever built. |
| Kenney "Racing Kit" — https://kenney.nl/assets/racing-kit (110 assets) | CC0 | 3,744,999 B (OpenGameArt mirror `Racing%20Kit%20(1.2).zip`) | Track-tile kit (tiles, billboards, grandstand…). `arenaScene.js` already covers barriers/fence/stands/lamps procedurally; pack-zip burden not justified. |
| "Free Low Poly Vehicles Pack" by rgsdev — https://opengameart.org/content/free-low-poly-vehicles-pack | CC0 (per page) | 1,443,472 B zip | Promising on paper (separated wheels, material-separated colours, muscle/sedan/pickup/SUV in one pack) but a zip needing extraction + format check, license only as an OGA page tag. Poly Pizza GLBs (#1, #2) were more directly usable; this is the best follow-up pack if more car bodies are ever wanted in bulk. |
| "PSX Style Cars" by GGBotNet — https://opengameart.org/content/psx-style-cars | CC0 (per page) | 2,610,303 B zip | Includes a "burned-out car" concept that fits a wreck slot, but 128×128 PSX textures, author-noted inconsistent inter-car scale, and .blend/.obj-only formats (Blender conversion needed). Style clash with the current smooth-shaded night arena. |
| "Male Low Poly Character" by pessiuff — https://poly.pizza/m/07wMEaAf6x | CC-BY 3.0 (per page) | 79,364 B (HEAD) | Static-human slot already covered by #4; rig status unverified. |
| Drummyfish "Low Poly Car" — https://opengameart.org/content/low-poly-car-3 | CC0 (per page) | `car.obj` 18.4 KB + separate 95 KB texture PNG | 228-tri oldschool flat-shaded static car, but needs its loose texture file wired separately and offers nothing over #1. |

No asset with an unclear or unverifiable license was downloaded. Paid
marketplace items surfaced by search (e.g. Poly Pizza "paid picks", Unity
Asset Store) were ignored.

---

## Ranked recommendation

Honest headline: **procedural is still better for everything playable.**
`buildCarMesh()` gives 5 sized bodies, swappable bumpers/cages/paint,
number plates, and a working damage system (hood/trunk/door/bumper pivots,
crumple) that no downloaded car can match — and no ≤5 MB CC0/CC-BY car found
is remotely "realistic": everything usable is flat-shaded low-poly to match
the current style. Khronos' realistic-material cars are either >5 MB demos
with baked-in logos (CarConcept) or a toy on a fabric base (ToyCar). External
assets win only as **one-off scenery**.

1. **Top car asset: "Car" (sedan) by Quaternius (#1, CC0)** — for **exactly one
   background wreck** outside the ring (swap out one procedural wreck in
   `arenaScene.js`). Correct metre scale, separate front wheels, flat-colour
   materials to recolour. Caveats: merged body (no damage pivots — never a
   player body), undersized Ø0.52 m wheels, front at +Z (rotate π to match
   game convention if needed). Runner-up "Car" by Poly by Google (#2) is
   strictly worse (×20 scale, merged mesh, atlas paint, CC-BY duty) — adopt
   only if its chunky silhouette is specifically liked. The follow-up
   **"Sports Car" (#7, CC0)** is the second wreck candidate — a distinct orange
   wedge silhouette with the same merged-body caveats; use it as the other
   outside-ring wreck, still never as a player body.
2. **Top crowd asset: the baked Quaternius "Man" (§8–§9, CC0)** — the Blender
   bake is done (`tools/blender/bake_man.py`), so the clapping and idle poses
   are now drop-in static figures (1.70 m, feet grounded, no skin/anims)
   that fit the existing clone+bob design in `src/three/crowd.js`; the
   clapping bake is the recommended front-row figure. **Budget alternative:**
   "Human V1" (#4, CC-BY 3.0) — lighter (1,298 vs 1,851 tris) and static as
   shipped, but faceless; rescale ×0.145 and recolour per clone for
   marshal/crew slots. **For the mass grandstand, keep the existing
   procedural chunk** (`public/assets/crowd/crowd_chunk.glb`): 48 varied figures per
   chunk already beats any single-pose clone army.
3. **Top prop: "Wheels Stack" by Quaternius (#5, CC0)** — drop-in upgrade for
   the procedural `tireStack()` at ×~1.7 scale; treaded, slightly askew stack
   reads better than smooth tori for ~1,824 tris. **Second prop: "Traffic
   Barrier" (#6, CC0)** — 364 tris, true-metre 1.55 m A-frame barrier for
   garage/ramp dressing via InstancedMesh; not a replacement for the 6 m
   physics barrier run.

### If adopting (credit lines for in-game credits screen)

Required (CC-BY — must appear if the asset is used):

```
"Car" by Poly by Google, https://poly.pizza/m/75h3mi6uHuC, licensed CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)
"Human V1" by Mike Chatterton, https://poly.pizza/m/6bpeYfAwKUp, licensed CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)
```

Optional courtesy (CC0 — not required, listed for completeness):

```
"Car" by Quaternius, https://poly.pizza/m/Cz6yDaUcM9 (CC0)
"Sports Car" by Quaternius, https://poly.pizza/m/OyqKvX9xNh (CC0)
"Man" by Quaternius, https://poly.pizza/m/HMnuH5geEG (CC0) — incl. baked static derivatives man_clapping_static.glb / man_idle_static.glb
"Wheels Stack" by Quaternius, https://poly.pizza/m/o1MJrkMUPN (CC0)
"Traffic Barrier" by Quaternius, https://poly.pizza/m/cM3aJPU9NS (CC0)
```

### Integration notes for whoever adopts these

- All load via the existing `GLTFLoader` path (`src/three/crowd.js`); no
  format conversion needed. The "Man" bake (§8–§9, `tools/blender/bake_man.py`)
  is done — re-running the script regenerates both static files.
- Remember the per-asset scale factors: #1 ×0.98–1.11 (near-native), #7 native
  (×~1.1 to Muscle size), #2 ×~0.05, #3 rigged source ×~0.36 **if ever baked
  again — the §8/§9 bakes are already normalized to 1.70 m, no rescale at
  load**, #4 ×~0.145, #5 ×~1.7, #6 ×1.0.
  Verify with `Box3.setFromObject()` in three.js — FBX-sourced files (#3, #5,
  #6) hide ×100 node scales that raw accessor bounds don't reveal.
- #1 and #7 front faces +Z; game convention is front = −Z.
- #5/#6 colours live in a shared 512×512 swatch atlas — overriding the
  material kills their two-tone look; recolour by editing the atlas region.

---

## 10. Crash samples — wired in (`public/assets/audio/`)

Recorded impact sounds played by `src/audio/audioEngine.js` (random variant per
hit, pitch/gain jitter, through the existing distance/pan/limiter chain, over a
quiet synthesized sub-thump). Until a sample finishes decoding — or if loading
fails — the synthesized impact layers play instead, so audio always works.
Engine/skid/crowd/horn/click/cheer remain synthesized. All sources are CC0
(attribution not required; courtesy credits under "Optional courtesy" below).
Original downloads are kept unmodified in `public/assets/web/audio/`; the shipped cuts
are produced by `tools/audio/prep_samples.py` (ffmpeg trim + loudnorm to
−16 LUFS, 44.1 kHz stereo MP3 128k) — re-running it regenerates them.

| # | Title — Author | Source page | Original in repo | License | Processed file (size, SHA-256) |
|---|---|---|---|---|---|
| 10a | "Car Crash" — squareal | https://freesound.org/people/squareal/sounds/237375/ | `public/assets/web/audio/crash-237375-squareal-car-crash-hq.mp3` (cropped 0.35–2.0 s) | CC0 1.0 | `public/assets/audio/crash-01.mp3` (27,629 B, `45678da8…07493`) |
| 10b | "Car Crash (with Glass)" — magnuswaker | https://freesound.org/people/magnuswaker/sounds/592388/ | `public/assets/web/audio/crash-592388-magnuswaker-car-crash-with-glass-hq.mp3` (0–2.1 s) | CC0 1.0 | `public/assets/audio/crash-02.mp3` (34,734 B, `f07fa97c…c7`) |
| 10c | "metal crash.wav" — AuDRoger | https://freesound.org/people/AuDRoger/sounds/471190/ | `public/assets/web/audio/crash-471190-audroger-metal-crash-hq.mp3` (0.10–0.55 s; played for soft hits) | CC0 1.0 | `public/assets/audio/crash-light.mp3` (8,403 B, `7e92cece…85b8`) |
| 10d | "Door Slam.wav" — evisneffo | https://freesound.org/people/evisneffo/sounds/66964/ | `public/assets/web/audio/thud-66964-evisneffo-door-slam-hq.mp3` (from 0.20 s) | CC0 1.0 | `public/assets/audio/thud-01.mp3` (13,418 B, `24b10089…eebd`) |
| 10e | "Door Slam - No Reverb.wav" — adriann | https://freesound.org/people/adriann/sounds/440261/ | `public/assets/web/audio/thud-440261-adriann-door-slam-no-reverb-hq.mp3` (0.12–0.97 s) | CC0 1.0 | `public/assets/audio/thud-02.mp3` (14,672 B, `a2b185b8…1649`) |
| 10f | "glass-shattering_05.ogg" — C_Rogers | https://freesound.org/people/C_Rogers/sounds/203377/ | `public/assets/web/audio/glass-203377-crogers-glass-shattering-05-hq.mp3` (untrimmed) | CC0 1.0 | `public/assets/audio/glass-01.mp3` (14,254 B, `bd1801f3…061f`) |
| 10g | "Car_Door_Hit.wav" — mickyman5000 | https://freesound.org/people/mickyman5000/sounds/340539/ | `public/assets/web/audio/side-340539-car-door-hit-hq.mp3` (full, 0.48 s) | CC0 1.0 | `public/assets/audio/side-01.mp3` (7,985 B, `f683c481…767f0`) |
| 10h | "Metal door impacted swings open" — DeqstersLab | https://freesound.org/people/DeqstersLab/sounds/767041/ | `public/assets/web/audio/side-767041-metal-door-impacted-swings-open-hq.mp3` (0–0.55 s) | CC0 1.0 | `public/assets/audio/side-02.mp3` (10,075 B, `224b203f…97297`) |
| 10i | "Metallic scrape 2" — magnuswaker | https://freesound.org/people/magnuswaker/sounds/641048/ | `public/assets/web/audio/scrape-641048-metallic-scrape-2-hq.mp3` (0.15–1.25 s) | CC0 1.0 | `public/assets/audio/scrape-01.mp3` (18,852 B, `77ae5560…0b92f`) |
| 10j | "Metal rail scrape" — Pól | https://freesound.org/people/P%C3%B3l/sounds/385939/ | `public/assets/web/audio/scrape-385939-metal-rail-scrape-hq.mp3` (0.8–2.0 s) | CC0 1.0 | `public/assets/audio/scrape-02.mp3` (20,106 B, `9dbb9617…2f5f3`) |
| 10k | "Car Crash_M-S.wav" — PauliusI | https://freesound.org/people/PauliusI/sounds/346301/ | `public/assets/web/audio/frontcrash-346301-car-crash-ms-hq.mp3` (3.35–4.65 s) | CC0 1.0 | `public/assets/audio/crash-03.mp3` (21,777 B, `d26c6200…3e61a`) |
| 10l | "Heavy metal thud on ground" — 7of9Designs | https://freesound.org/people/7of9Designs/sounds/640204/ | `public/assets/web/audio/thud-640204-heavy-metal-thud-on-ground-hq.mp3` (full, 0.78 s) | CC0 1.0 | `public/assets/audio/deep-01.mp3` (13,000 B, `5d2b7ac0…ee594`) |
| 10m | "Metal resonant deep thud" — SoundDesignForYou | https://freesound.org/people/SoundDesignForYou/sounds/697751/ | `public/assets/web/audio/thud-697751-metal-resonant-deep-thud-hq.mp3` (0–0.9 s) | CC0 1.0 | `public/assets/audio/deep-02.mp3` (15,508 B, `d836436a…4207f`) |

Direct files (Freesound HQ previews of the same CC0 works; originals need a
free Freesound login, previews do not):
`https://cdn.freesound.org/previews/237/237375_1502374-hq.mp3`,
`https://cdn.freesound.org/previews/592/592388_11537497-hq.mp3`,
`https://cdn.freesound.org/previews/471/471190_9938764-hq.mp3`,
`https://cdn.freesound.org/previews/66/66964_913121-hq.mp3`,
`https://cdn.freesound.org/previews/440/440261_185249-hq.mp3`,
`https://cdn.freesound.org/previews/203/203377_3569783-hq.mp3`.

Optional courtesy (CC0 — not required):

```
"Car Crash" by squareal, https://freesound.org/people/squareal/sounds/237375/ (CC0)
"Car Crash (with Glass)" by magnuswaker, https://freesound.org/people/magnuswaker/sounds/592388/ (CC0)
"metal crash.wav" by AuDRoger, https://freesound.org/people/AuDRoger/sounds/471190/ (CC0)
"Door Slam.wav" by evisneffo, https://freesound.org/people/evisneffo/sounds/66964/ (CC0)
"Door Slam - No Reverb.wav" by adriann, https://freesound.org/people/adriann/sounds/440261/ (CC0)
"glass-shattering_05.ogg" by C_Rogers, https://freesound.org/people/C_Rogers/sounds/203377/ (CC0)
"Car_Door_Hit.wav" by mickyman5000, https://freesound.org/people/mickyman5000/sounds/340539/ (CC0)
"Metal door impacted swings open" by DeqstersLab, https://freesound.org/people/DeqstersLab/sounds/767041/ (CC0)
"Metallic scrape 2" by magnuswaker, https://freesound.org/people/magnuswaker/sounds/641048/ (CC0)
"Metal rail scrape" by Pól, https://freesound.org/people/P%C3%B3l/sounds/385939/ (CC0)
"Car Crash_M-S.wav" by PauliusI, https://freesound.org/people/PauliusI/sounds/346301/ (CC0)
"Heavy metal thud on ground" by 7of9Designs, https://freesound.org/people/7of9Designs/sounds/640204/ (CC0)
"Metal resonant deep thud" by SoundDesignForYou, https://freesound.org/people/SoundDesignForYou/sounds/697751/ (CC0)
```
