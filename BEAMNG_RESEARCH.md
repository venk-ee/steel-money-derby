# BeamNG.drive damage model — research & adaptation plan for Steel Money Derby

Date: 2026-12-10 · Scope: read-only research. Codebase facts below verified in the working tree (`src/three/carMesh.js`, `src/physics/damage.js`, `src/physics/vehicles.js`,
`src/three/particles.js`); the uncommitted `panelDamage` work in `damage.js` is included as found. No code was changed for this doc.

**Verdict in one paragraph:** BeamNG is not "vertex dents" — the car *is* a spring network and the mesh only follows it. We cannot (and need not) replicate that on cannon-es,
but ~80% of the *perceived* realism is achievable with: (1) permanent local vertex dents driven off the existing contact point, (2) panel-threshold part detachment with
ballistic clones, (3) staged tire/rim/glass visuals on the existing per-wheel/per-panel state, and (4) scalar frame-bend feeding the existing steering pull. No engine swap:
true soft-body in-browser exists (Rapier, Ammo/Bullet) but is a rewrite, not a feature.

---

## 1. How BeamNG actually works (own words, sourced)

### 1.1 Topology: mass points + distance springs, mesh follows

- A vehicle is a lattice of **nodes** (dimensionless mass points with position, weight, friction, collision flags) connected by **beams**: massless spring/dampers that only
  try to keep two nodes a set distance apart. Beams transmit no torque and cannot bend; rigidity comes from triangulation — an unbraced box collapses, diagonal braces make it
  solid. Suspension, chassis, engine, wheels are all the same node/beam fabric. [BeamNG soft-body page](https://beamng.com/game/about/physics), [JBeam
  intro](https://documentation.beamng.com/modding/vehicle/intro_jbeam), [Beams](https://documentation.beamng.com/modding/vehicle/sections/beams),
  [Nodes](https://documentation.beamng.com/modding/vehicle/sections/nodes)
- **Collision is node-vs-triangle only** (beams don't collide): nodes collide with terrain heightmap, static level triangles, and vehicle "collision triangles" defined by node
  triples; forces start ~2.5 cm before contact (anti-clip). Consequence: when structure crumples, the collision shape crumples with it — deformation is physical, not cosmetic.
  [Nodes](https://documentation.beamng.com/modding/vehicle/sections/nodes)
- **The visible mesh is a "flexbody"**: each mesh vertex is bound to 3–4 nearby nodes (centre + VX/VY [+VZ] at ~90°) and is moved by them every physics step. Bad bindings
  cause mesh "spikes"; modders lay nodes in grids to avoid this. So deformation *propagates*: a hit displaces nodes, beams drag their neighbours, and distant panels move
  because the lattice carries the load. [Flexbodies](https://documentation.beamng.com/modding/vehicle/sections/flexbodies)
- Scale reference (community/dev-forum figures, not an official spec): ~300–400 nodes and ~4,000 beams for an average car, solved at 2,000 updates/s. [Dev forum
  answer](https://www.beamng.com/threads/what-official-vehicle-in-beamng-has-the-most-nodes.16388/), [physics-rate post](https://beamng.com/posts/159210)

### 1.2 Elastic vs permanent vs broken: three separate beam thresholds

Per-beam properties (doc defaults in brackets) [Beams](https://documentation.beamng.com/modding/vehicle/sections/beams):

- `beamSpring` [4,300,000 N/m] / `beamDamp` [580 N/m/s] — elastic stiffness/damping. Low spring = squashes easily but **springs back** (suspension, rubber). Structural beams
  are ~8·10⁶, steering rack ~1.4·10⁷. [JBeam intro](https://documentation.beamng.com/modding/vehicle/intro_jbeam)
- `beamDeform` [220,000 N] — force above which the beam's rest length permanently changes: plastic deformation. Example roof beams in the docs: `beamDeform:32700,
  beamStrength:FLT_MAX` (bend, never tear). `deformLimit`/`deformLimitExpansion` cap how far it can stretch/shorten.
  [Beams](https://documentation.beamng.com/modding/vehicle/sections/beams)
- `beamStrength` [FLT_MAX = unbreakable] — force at which the beam snaps and stops connecting its nodes. Weak attachment beams ⇒ part detaches. **BreakGroups** make a set of
  beams snap together (e.g. all bumper mounts), and breaking beams also removes/trims the bound mesh polygons unless `disableMeshBreaking`.
  [Beams](https://documentation.beamng.com/modding/vehicle/sections/beams), [physics page](https://beamng.com/game/about/physics)
- **DeformGroups**: when a beam in a group deforms past `deformationTriggerRatio` (typical <0.1, i.e. >10% length change) or breaks, one-shot effects fire — glass/light
  material swaps and powertrain damage. This is BeamNG's equivalent of our panel thresholds. [Beams](https://documentation.beamng.com/modding/vehicle/sections/beams)

**There is no global "dent vs tear" energy table.** Severity is emergent from per-beam force thresholds (N) authored per structure, plus the ratio triggers above. Any browser
adaptation must invent its own mapping from contact impulse → dent depth/detach (see §3.2).

### 1.3 Tires: a separate pressure-wheel simulation

- Each wheel is auto-generated from hub nodes (rim) + tire nodes (carcass/tread) joined by many beams: anisotropic radial beams (soft in compression = squish, strong in
  extension), L-beams and reinforcement beams for sidewall lateral stiffness, plus a **pressure group** (`pressurePSI`, car road tires ~25–35 PSI; `maxPressurePSI` caps
  spikes). Hub beams are stiff (rigid rim), tire beams are soft. Typical wheels use 16 rays. Bent rims wobble, tires deflate and can be ripped apart; damage is possible
  precisely because rim and tire are separate node sets. [Pressure Wheels](https://documentation.beamng.com/modding/vehicle/sections/wheels), [new wheel/tire
  model](https://beamng.com/game/news/blog/the-new-wheel-and-tire-model)
- Tire friction is per-node with load-sensitivity (`noLoadCoef`→`fullLoadCoef`) and a Stribeck static→sliding transition — a deflated/bent tire genuinely grips and rolls
  differently. [Pressure Wheels](https://documentation.beamng.com/modding/vehicle/sections/wheels)
- `axleBeams`: beams representing half-shafts; when they break, drive torque to that wheel is disabled — this is how broken axles/driveshafts manifest, mechanically, not by
  flag. [Pressure Wheels](https://documentation.beamng.com/modding/vehicle/sections/wheels)
- Hubcaps have their own breakGroup (`hubcapBreakGroup`) and detach as simulated parts. [Pressure Wheels](https://documentation.beamng.com/modding/vehicle/sections/wheels)

### 1.4 Glass, fluids, powertrain, frame bend

- **Glass is binary**: intact or broken texture, switched by deformGroup; windshields use laminated crack patterns, side/rear tempered glass uses dense granular cracks with a
  hole; the underlying mesh/triangles can also break to make a real hole. [Glass damage
  textures](https://documentation.beamng.com/modding/vehicle/vehicle-art/texturing/glass-damage-textures),
  [Beams](https://documentation.beamng.com/modding/vehicle/sections/beams)
- **Fluids/thermals are a coupled simulation**, not particles: coolant/oil/block/manifold temperatures with radiator & coolant leaks, head-gasket, piston-ring and bearing
  damage, oil starvation → seizure. [0.5.3 patch notes](https://beamng.com/game/news/patch/version-0-5-3-released), [Debug
  Tools](https://documentation.beamng.com/modding/vehicle/intro_jbeam/debugtools) Fuel tanks leak rapidly when their `breakTriggerBeam` breaks (`energyStorage`). [Energy
  Storage](https://documentation.beamng.com/modding/vehicle/sections/energystorage) Radiator/engine node groups also place failure smoke and intake-water flooding (engine
  lock-up). [Nodes](https://documentation.beamng.com/modding/vehicle/sections/nodes)
- **Frame bend → alignment is emergent**: suspension/steering nodes are part of the same lattice, so permanent node displacement changes toe/camber/caster and the car pulls;
  the wheel system even exposes steer-axis nodes for caster computation. There is no separate "alignment damage" stat. [Pressure
  Wheels](https://documentation.beamng.com/modding/vehicle/sections/wheels), [Flexbodies](https://documentation.beamng.com/modding/vehicle/sections/flexbodies)

---

## 2. Browser / three.js feasibility (verified)

- **cannon-es has no soft bodies.** It is a rigid-body engine (Body/Shape/constraints/RaycastVehicle); its cloth example is a grid of particle *rigid bodies* joined by
  DistanceConstraints — a surface sheet, no volume, no plasticity. [cannon-es repo](https://github.com/pmndrs/cannon-es/blob/master/readme.md), [threejs_cloth
  example](https://github.com/pmndrs/cannon-es/blob/master/examples/threejs_cloth.html) The three.js cloth example is likewise a Verlet surface constraint solver.
  [webgl_animation_cloth](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_animation_cloth.html)
- **Ammo.js (Bullet, zlib licence)** does have soft-body rope/cloth/volume demos and three.js ships `physics_ammo_cloth/volume` examples — but adopting it means replacing
  cannon-es + RaycastVehicle for the whole game. [ammo.js](https://github.com/kripken/ammo.js), [three.js ammo cloth](https://threejs.org/examples/physics_ammo_cloth.html)
- **Rapier.js (Apache-2.0)** now exposes real soft bodies in JS: particles/edges/cells, volumetric bodies, plasticity (`plasticYield`) and tearing (`tearStrain`), skinning a
  detailed mesh to a coarse lattice, and an FEM solver for stiff bodies ("e.g. the chassis of a car") that *factorizes a linear system every timestep* — i.e. expensive by
  design. This is the only credible "true BeamNG" browser route, and it is an engine rewrite (vehicle controller included), not advisable for 9 cars at 60 fps in this project.
  [Rapier soft bodies (JS)](https://rapier.rs/docs/user_guides/javascript/soft_bodies), [Rapier about](https://rapier.rs/docs/)
- **Vertex-dent deformation is cheap if event-driven.** three.js `BufferGeometry.computeVertexNormals()` is O(faces); `position.needsUpdate` re-uploads the buffer once. On
  discrete hits (our pair cooldown is already 150 ms) this is noise; per-frame for 9 cars it is not. Recompute normals **only for meshes a hit touched, coalesced to once per
  car per frame** (§3.2). Method references: [three.js issue on extrude normals](https://github.com/mrdoob/three.js/issues/9862), morph-target discourse (CPU displacement +
  re-upload is the standard alternative) [discourse](https://discourse.threejs.org/t/deform-vertices-and-then-return-to-original-shape/6451).
- **Our geometry caveat (important):** `extrudeProfile` uses `steps:1, bevelSegments:2, curveSegments:16`. Side walls follow the shape outline, so resolution exists *along the
  profile perimeter*, but the two large caps are earcut triangulations of that outline — few/no interior vertices on big flat faces (doors, body sides). Dents will read as
  pulled facets unless profile stations are densified (§3.2) and pivot rotations carry the larger panels. Measure first: log `geometry.attributes.position.count` per part in a
  dev build before tuning radii.
- **Open-source demos worth knowing (conceptual steal-permit only; licences checked):**
- three.js examples — `webgl_animation_cloth` (Verlet surface cloth), `physics_ammo_cloth/volume` — MIT. [three.js](https://github.com/mrdoob/three.js)
- cannon-es `threejs_cloth.html` — particle+distance-constraint sheet — MIT. [cannon-es](https://github.com/pmndrs/cannon-es)
- ammo.js Bullet soft-body rope/cloth/volume demos — zlib. [ammo.js](https://github.com/kripken/ammo.js)
- Rapier JS soft-bodies incl. plasticity/tearing/skinning — Apache-2.0. [Rapier](https://rapier.rs/docs/user_guides/javascript/soft_bodies)
- `sbobyn/three-voxel-destruction` (MIT, on MIT three-avbd) — Teardown-style voxel car on a track, WebGPU/r186: impressive detachable debris, wrong representation (voxels) and
  wrong three version for us; steal only the "parts become ballistic pieces" idea. [repo](https://github.com/sbobyn/three-voxel-destruction)
- No maintained three.js *car-panel denting* demo was found; the r/threejs thread asking exactly this ("Implement collision deformation and glass broken effects") is an
  unanswered question, i.e. the dent-from-contact approach in §3 is the mainstream pattern, not an exotic one.
  [thread](https://www.reddit.com/r/threejs/comments/1skaw5v/implement_collision_deformation_and_glass_broken/)

---

## 3. Adaptation plan for this codebase

State today (verified): `buildCarMesh(c)` returns `parts:{hoodPivot,trunkPivot,doorL,doorR,roofSlab, bumperF,bumperR,fenders,lower}` (`carMesh.js`); `applyDamageVisual(car)`
is purely scalar (`d=car.damage/100`: pivot rotations, bumper/pull-in, `bodyG.scale.y`). `damage.js:handleCollision` already computes the world contact point `_cp`,
`victimLocal`, `dmg`, `impact` (≥1.7 m/s to qualify, 150 ms/pair cooldown), damage zones, `applyPanelDamage` (falloff over nose/hood/fenders/doors/roof/ rear/wheels ±
per-wheel `car.tires[]`), and calls `spawnSparks/spawnDebris/spawnDust`. `vehicles.js` already has tire-based steering pull + friction tiers in `applyDrive`, and `syncCarMesh`
per frame. `particles.js:spawnDebris(p,count,power=5)` is a pool of 46 generic small boxes (life 1.2–2.4 s) — fine for chunks, not whole parts. Default race = 9 cars (player +
8).

### 3.1 Record the impact properly (`src/physics/damage.js`, `handleCollision`)

After `victimLocal`, `dmg`, `impact` are computed (before `applyPanelDamage`): compute a world dent direction as relative velocity into the victim, `dir = (attacker?
attacker.body.velocity−victim.body.velocity : victim.body.velocity)` normalized (contact normal `c.ni` sign conventions are fiddly; relative velocity is robust and already
available), then store on the victim: `car.lastImpact={p:_cp.clone(), d:dir, dmg, impact, zone:lastHitZone}`. Call the dent applier (§3.2) for the victim only. Also add
`bumperF/bumperR` keys to `ensurePanelDamage` + the `panels` falloff list (low gate `|local.y|<.35`, radius ~1.0 at `z=∓len/2`) so bumpers get their own thresholds instead of
borrowing nose/rear.

### 3.2 Permanent dents (`src/three/carMesh.js` — replace/extend `applyDamageVisual`)

Registration at build (`buildCarMesh`/`extrudeProfile` call sites): for each deformable mesh store `mesh.userData.basePos = Float32Array.from(posAttr.array)` and push `{mesh,
cap}` into `parts.deformables`. Deform: **`lower`** (main body), **hood panel** (capture the currently anonymous extrude return inside `hoodPivot`), **trunk panel** (same,
when present), **door panels** (capture return in `makeDoor`), greenhouse **band** (minor, low cap). Do **not** deform: glass, roofSlab (RoundedBox), bumpers (group
transforms/detach instead), fender tori, grille/lamp boxes, wheels (§3.5).

Precondition — densify: insert interpolated stations every ~0.25 m along the long straight runs of the lower/hood/trunk/door shapes (bottom edge, deck/hood top lines) reusing
`interpY`/station arrays; leave curves/bevel as-is. This keeps silhouettes identical and gives the dent field vertices to move.

`applyImpactDent(car, hit)` algorithm (called from `damage.js`, never per frame):

1. Severity `s = clamp(dmg/18, 0, 1)` (dmg here is the existing panel-scale damage, cap ~24). Gate: only if `dmg ≥ 3 && impact ≥ 2.5`. Radius `R = 0.45 + 0.45·s` m; this hit's
   peak depth `depth = 0.04 + 0.20·s^1.2` m, per-mesh capped (lower .30, hood .18, trunk .20, doors .14, band .10).
2. Per deformable mesh: `mesh.updateWorldMatrix(true,false)`, convert hit point/direction into mesh local space (`worldToLocal`, `transformDirection`). Because hood/trunk/door
   meshes live under pivots, this generic conversion is what makes one code path work for all of them.
3. For each vertex: use **base** position `b`; `dist=|b−hit|`; if `dist<R`: `w=(1−(dist/R)²)²` (smooth, zero at rim — no hard crease ring); candidate displacement `disp =
   −dir·depth·w + baseNormal·bulge`, bulge ring `0.25·depth·w·smoothstep(.7,1,dist/R)` (metal pushed out around the dent); newPos = curPos + disp, then clamp `|newPos−b| ≤
   cap` (cumulative per-vertex cap ≈ .35 m lower, .25 doors/hood) — repeated hits deepen but never invert the panel. Displacement is a pure function of base position ⇒
   duplicated verts of the non-indexed ExtrudeGeometry move together; no tearing. Stop after 2,500 moved verts per hit (safeguard). 4. Mark `mesh.userData.dentDirty=true`.
   `flushDentNormals(car)` (called once per frame from `vehicles.js:syncCarMesh` if any dirty): `geometry.computeVertexNormals()`, set `position.needsUpdate` +
   `normal.needsUpdate`. Cost guard: skip normal recompute when this hit's depth < .06 m (imperceptible). Note: ExtrudeGeometry is non-indexed, so computeVertexNormals = flat
   facets; visually test — either accept (matches low-poly look) or `mergeVertices` the small hood/trunk/door panels once at build (build-time cost only) for smooth normals.
   Do not merge `lower`.

`applyDamageVisual` rewrite (same file, panel-driven, null-safe fallback to scalar `d`): hoodPivot.rotation.x from `panelDamage.hood` (−0.55 rad at 100; −0.95 flung at ≥85),
trunkPivot from `rear`, doorL/R rotation.z + x-offset from their own panels, roofSlab from `roof`, bumpers pulled in by `bumperF/R` (until detach, §3.4), keep global
`bodyG.scale.y=1−d·.10`, `bodyG.position.y=−d·.05`.

### 3.3 Detachable parts (`damage.js` thresholds → `vehicles.js` flush → `particles.js` ballistic pool)

- `damage.js`: after `applyPanelDamage`, check thresholds once (guard `car.detached[key]`): bumperF `panelDamage.bumperF ≥ 62 + armor·1.6` (stock sheds early, plow late; armor
  from `stats`/bumper cfg), bumperR same vs rear bumper armor; doorL/R ≥ 88 (≥96 with pro cage — cage already cuts `dmg` via `prot`, keep simple); fender flare meshes ≥ 90
  (hide only). On trigger: `car.detachQueue.push({key, p:_cp.clone(), d:hitDir})`; set `car.detached[key]=true`.
- `carMesh.js:applyDamageVisual`: hide detached parts (`part.visible=false`) — idempotent.
- `vehicles.js:syncCarMesh` (top): `flushDetaches(car)` consumes the queue: clone the part (`part.clone(true)` shares geometry/material — visual only, never dispose), place at
  its world transform, velocity `car.body.velocity·.55 + d·2.5 + up·2`, register with particles; also fire existing `spawnDebris(pos, 5, 6)` for chunk spray. Hiding in
  applyDamageVisual + clone spawn here keeps damage.js free of scene-graph work.
- `particles.js`: add `spawnPartDebris(obj, vel, angVel, life=4)` + a small ballistic pool updated in `updateParticles` exactly like the existing debrisPool (gravity −12,
  ground bounce at y≈.06·scale, spin decay, shrink-out in last 0.5 s since materials are shared). Store the `scene` from `initParticles(scene)`. No new cannon bodies in this
  phase (clones may clip — acceptable illusion); optional phase-3: pooled `CANNON.Body` Box/Sphere for wheels only.

### 3.4 Wheels: bent rim / deflate / shredded (`carMesh.js:makeWheelMesh` tags + `damage.js` stages + `vehicles.js:applyDrive`)

Tag wheel children in `makeWheelMesh` (`userData.part='tire'|'rim'|'brake'` — tire lathe is child 0; rim = barrel/spokes/lips/hub). **Never deform wheel geometry in place**:
geometry is cached/shared by all 4 wheels of a car. Use per-mesh transforms (safe) driven by `car.tires[i]` stages, edge-triggered in `damage.js` right after the
`car.tires[bestI]` update (store `car.tireStage[i]`, orig radius `stats.radius`):

| tire cond | visual (`applyDamageVisual`/new `applyTireVisuals`) | physics (one-way, on crossing) |
|---|---|---|
| >65 | none | — |
| 35–65 bent rim | rim meshes scale radial ×.94 + hub/lip x-offset .015 | — (steering pull already reacts) |
| ≤25 deflated | tire mesh scale (x1.18 bulge, y/z .80), rim ×.92 | `wheelInfos[i].radius *= .86`; friction tier already exists |
| ≤10 shredded | tire mesh hidden (rim-only), sparks at wheel when moving (`updateDamageFx`) | radius → .65× orig total; brake locked on that wheel in `applyDrive` |

Note the deflate squash is baked in wheel-local space so it rotates with the wheel — reads as wobble/flat-spot; a true "sag stays at bottom" tire needs a non-spinning parent,
not worth it here.

### 3.5 Glass cracks + lights (`src/three/textures.js`, `carMesh.js`)

Add `crackTex` to `textures.js` (256² canvas: radial cracks from a corner + concentric arcs, white lines on transparent). In `buildCarMesh`, add 3 decal planes to `bodyG`
(windshield: width `wid*.72`, on the P.bf→roofF slope computed from existing profile stations, offset +.02 along slope normal; side L/R: at `x=±wid*.395`, y between beltY and
glassTopY, z at doorZ), MeshBasicMaterial transparent/depthWrite:false, `visible=false`, stored as `parts.glassCracks`. UV mapping on the extruded glass itself is
shape-coordinate based and fiddly — decals are robust and cheap. In `applyDamageVisual`: windshield visible if `nose≥35 || roof≥30`; sideL if `doorL≥45 || roof≥40` (mirror R).
Lights: capture local `hlMat/tlMat` into `parts`; at `nose≥50` set headlight emissiveIntensity .25/grey, rear ≥50 likewise. (This mirrors BeamNG's binary texture swap.)

### 3.6 Frame bend + mechanical propagation (`damage.js` accumulate → `carMesh` apply → `vehicles.js:applyDrive`)

Accumulate in `handleCollision`: `car.bend={yaw,pitch,roll}` — pitch `−=dmg·.0012` (cap ±.05, front hits nose-down; sign-flip after visual check), roll `+=
sign(victimLocal.x)·dmg·.001` (cap ±.07), yaw from side hits `+= sign(victimLocal.x)·dmg·.0008` (cap ±.05). `applyDamageVisual`: `bodyG.rotation.set(bend.pitch, bend.yaw,
bend.roll)` (bodyG origin is car centre/ground, small angles read correctly; wrecks in arenaScene set this manually and are unaffected). `applyDrive`: add `bendPull =
clamp(car.bend.yaw·2.2, −.14, .14)` into the existing `steerBias` sum (existing tire-pull term stays). Optional phase-3 camber illusion in `syncCarMesh`: premultiply each
front wheel quaternion by a car-forward tilt ∝ `(fenderFL−fenderFR)/100·.12` rad (visual only).

Mechanical flags (phase 3, mostly existing scalars): `nose≥55` → `car.leakCoolant` (extra `engineCond` drain in `updateDamageFx` + drip points below); `rear≥65` →
`car.leakFuel` (boost drain ↑, fire threshold in `updateDamageFx` lowered); wheel panel ≥100 or side `dmg>16` at a wheel → that corner `car.axleBroken[i]`: `applyDrive` zeroes
engine force for that driven wheel and locks its brake (open-diff / seized-hub illusion). `particles.js`: add a tiny drip Points pool (reuse the dust `mk` pattern,
green/orange, gravity) with `spawnDrip(p)` called from `updateDamageFx` at low rate while leaking. Engine seizure already emerges: `engineCond→0` removes power via `powerMul`
in `applyDrive` — set its floor to 0 when `leakCoolant && engineCond<=0`.

### 3.7 Performance budget & safeguards (per hit, not per frame)

| item | budget | enforcement |
|---|---|---|
| dent scan | ≤2,500 verts moved/hit; gate `dmg≥3, impact≥2.5` | cumulative cap vs `basePos`; existing 150 ms pair cooldown |
| normals | ≤1 flush/car/frame, only meshes touched this frame | `dentDirty` flags flushed in `syncCarMesh`; skip if depth<.06 |
| allocations | 0 in steady state | pregenerated `basePos`; temp vectors module-level (existing `_cp/_vl` pattern) |
| detach | ≤ ~10 events/race/car | once-guards; clone shares geometry; pool cap 24 ballistic parts |
| regression guard | 9 cars worst case pile-up | log `position.count` per part + `performance.now()` around flush in dev; target <1.5 ms/hit |

No per-frame geometry work anywhere: `updateDamageFx`/`syncCarMesh` only read flags/stages.

---

## 4. Honest limits — BeamNG vs closest illusion

| BeamNG does | We cannot (rigid cannon-es box chassis) | Closest illusion (this plan) |
|---|---|---|
| Lattice carries load to far structure; secondary crumple | No node propagation; collision box never changes shape | Local falloff dent + scalar `bend` yaw/pitch/roll of bodyG |
| Deformed collision shape (cars fold around each other) | Dents are visual only; overlapping boxes still push cars apart | Keep chassis box; cap dent depth ≤.3 m so it never looks detached from physics |
| Tire carcass pressure, load-sensitive grip, rim bend physics | RaycastVehicle point wheels | Stage scales + radius/friction/brake tiers on per-tire condition |
| Glass mesh actually holes/shatters | No mesh fracturing | Crack decal planes + light dimming (same binary-swap idea as BeamNG) |
| Thermal/fluid sim (leaks→overheat→seize, fuel loss) | No fluid/thermal state | Leak flags draining existing `engineCond`, drip points, existing smoke/fire sprites |
| Driveshaft/half-shaft breaks kill torque to a wheel | No driveline model | Per-wheel force zeroing + brake lock flags in `applyDrive` |
| Detached parts are simulated bodies | Cannon bodies per part = cost/complexity | Ballistic visual clones (phase 3: pooled cannon body for wheels only) |
| Elastic flex under load, vibration | Rigid mesh between hits | Pivot rotations by panel damage (hood/door/trunk fling) |

---

## 5. Phased implementation order (for the follow-up coding agent)

1. **Dents + panel pivots (do first, biggest win):** `damage.js:handleCollision` record `car.lastImpact` + add bumperF/R panel keys; `carMesh.js:buildCarMesh` register
   `parts.deformables` + densify profile stations + expose hood/trunk/door panel meshes; new `applyImpactDent`/`flushDentNormals` and panel-driven `applyDamageVisual`
   replacement; `vehicles.js:syncCarMesh` flush dirty normals once per frame.
2. **Glass, lights, tire stages, detachables:** `textures.js:crackTex`; `carMesh.js` crack decals + `makeWheelMesh` part tags + tire-stage visuals in `applyDamageVisual`;
   `damage.js` detach thresholds/queue + tire stage edge-triggers; `particles.js:spawnPartDebris` ballistic pool; `vehicles.js:flushDetaches` in `syncCarMesh`, radius/brake
   changes in `applyDrive`.
3. **Frame bend, leaks, wheel-off:** `damage.js` `car.bend` accumulation + leak/axle flags; `carMesh.js` bodyG rotation; `vehicles.js` bend steering pull + per-wheel
   force/brake cuts + optional camber premultiply in `syncCarMesh`; `particles.js` drip pool; `updateDamageFx` leak drains. Wheel detach last (wheel panel ≥100 && tire ≤0:
   hide wheel, radius→.15·orig so chassis sags, spawn clone as rolling debris).

Acceptance checks per phase: head-on wall hit shows persistent dent + hood pop; no console errors; `npm run lint` clean; FPS unchanged in a 9-car pile-up (watch the §3.7 log);
garage showcase still renders pristine cars (build path must register basePos without deforming).

## Sources

BeamNG: [physics](https://beamng.com/game/about/physics) · [JBeam intro](https://documentation.beamng.com/modding/vehicle/intro_jbeam) ·
[Beams](https://documentation.beamng.com/modding/vehicle/sections/beams) · [Nodes](https://documentation.beamng.com/modding/vehicle/sections/nodes) ·
[Flexbodies](https://documentation.beamng.com/modding/vehicle/sections/flexbodies) · [Pressure Wheels](https://documentation.beamng.com/modding/vehicle/sections/wheels) ·
[wheel/tire model blog](https://beamng.com/game/news/blog/the-new-wheel-and-tire-model) · [glass
textures](https://documentation.beamng.com/modding/vehicle/vehicle-art/texturing/glass-damage-textures) ·
[energyStorage](https://documentation.beamng.com/modding/vehicle/sections/energystorage) · [0.5.3 thermals](https://beamng.com/game/news/patch/version-0-5-3-released) Browser:
[cannon-es](https://github.com/pmndrs/cannon-es/blob/master/readme.md) · [cannon-es cloth](https://github.com/pmndrs/cannon-es/blob/master/examples/threejs_cloth.html) ·
[three.js cloth](https://github.com/mrdoob/three.js/blob/dev/examples/webgl_animation_cloth.html) · [ammo.js](https://github.com/kripken/ammo.js) · [Rapier soft
bodies](https://rapier.rs/docs/user_guides/javascript/soft_bodies) · [three-voxel-destruction](https://github.com/sbobyn/three-voxel-destruction)
