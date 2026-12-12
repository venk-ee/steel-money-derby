# STEEL MONEY — Demolition Derby

STEEL MONEY is a browser demolition derby built with Three.js and cannon-es:
build a car part-by-part in a 3D garage, then fight AI opponents in a
mud-ring arena. Cars run on rigid-body `RaycastVehicle` physics, and the
damage model — panel-level crumpling, energy-driven vertex dents inspired by
BeamNG.drive (see [BEAMNG_RESEARCH.md](BEAMNG_RESEARCH.md)), detachable
bumpers/doors, and mechanical effects that change how a car drives — is
cosmetic *and* mechanical, not just visual.

[Live demo](https://venk-ee.github.io/steel-money-derby/)

## Run it

TypeScript + Vite (opening via `file://` will be blocked by CORS):

```bash
npm install
npm run dev
# open http://localhost:5173
npm run build   # typecheck + production build into dist/
npm run preview # serve the production build locally
```

The game source is strict TypeScript (`tsconfig.json`, shared domain types
in `src/core/types.ts`); three@0.160.0 and cannon-es@0.20.0 come from npm
(pinned, same versions the old CDN importmap served). Runtime files under
`public/assets/` are copied into `dist/` unchanged and keep their
`assets/...` URLs. GitHub Pages deploys the Vite build via
`.github/workflows/pages.yml` (Actions).

## Controls

| Key | Action |
|---|---|
| W A S D / arrows | Drive / steer (S brakes, then reverses) |
| Space | Handbrake spin |
| Shift | Boost — needs W held and boost banked by scoring hits/KOs |
| C | Chase / hood camera (countdown/racing only) |
| R | Reset upright if flipped (racing only) |
| H | Horn in countdown/racing; Hide/Show garage UI in the garage |
| M | Mute / unmute |
| Esc | Close Help if open; otherwise back to garage from countdown/racing (no-op in garage) |
| Gamepad | Left stick steer, RT throttle, LT brake/reverse, LB handbrake, RB boost, Y camera, X horn |

Touch devices (`pointer:coarse`) get on-screen buttons (`#touchUI` in
`index.html`, bound to the same key state in `src/game/input.ts`): ◀ ▶ steer,
GAS (W), REV (S), SPIN (Space), BOOST (Shift) — hold GAS + BOOST to boost.

## Debug & low-end mode

Append a flag to the dev-server URL — presence is enough, and flags combine
(`?lowfx&debug`):

- `?lowfx` — low-end rendering: no antialiasing, `powerPreference: 'low-power'`,
  pixel ratio 1, shadows disabled, the PMREM studio environment skipped, and
  the post-processing stack bypassed (direct render)
  (`src/three/renderer.ts`, `src/three/postprocessing.ts`, wired in `src/main.ts`).
- `?headless` — RL fast mode: the simulation still steps (physics/AI/damage,
  particles, camera rig and impact-audio triggers all run), but rendering
  (`post.render` in garage and arena), HUD DOM updates
  (`updateHUD`/`drawMinimap`/`tickDamageFlash`) and engine/skid audio updates
  are skipped, and the garage showcase animation stops. Flags combine
  (`?debug&headless&seed=7`); `?headless` alone also exposes the
  `__steelMoney` debug API below. Toggle at runtime with
  `__steelMoney.setHeadless(on)`; `snapshot().headless` reports the state.
- `?debug` — exposes `window.__steelMoney = { S, startDerby, exitToGarage, ... }`
  (`src/main.ts`) for the browser console, e.g. inspect
  `__steelMoney.S.mode` / `.cars` / `.playerCar`, or jump straight in and out
  with `__steelMoney.startDerby()` / `__steelMoney.exitToGarage()`. It is also
  the AI-agent sandbox (all of it `?debug`-only; human play is unchanged):
  - `snapshot()` — plain JSON-safe observation (numbers rounded to 3dp):
    `{mode, raceTime, raceTimer, opponents, timeScale, headless, carsAlive,
    nearestOpponent:{id,relPos:[x,z],dist,closingSpeed}|null, centerDist,
    headingToCenter, player:{id,alive,pos,vel,fwdSpeed,speedMph,gear,heading,damage,
panelDamage:{nose,hood,fenderFL,fenderFR,doorL,doorR,roof,rear,wheelFL,wheelFR,wheelRL,wheelRR}|null,
    upY,wheelsOnGround,boosting,
    engineCond,tires,boost,points,kos,aliveCount,reward:{total,dealt,taken,kos}}|null,
    cars:[{id,isPlayer,alive,pos,vel,damage,panelDamage,upY,points,kos,name}]}`.
    `panelDamage` is null until a car's first qualifying hit; `upY` is the y of the
    car's rotated up vector (1 = upright, <0.25 = flipped); `boosting` is the player's
    latest read input. `player.reward` is the dense RL reward channel (cumulative per car,
    `getRewardState()` in `src/physics/damage.ts`): `dealt` sums actual victim damage
    increases this car caused (delta of `victim.damage` around the hit, clamped 0..100),
    `taken` sums damage this car actually took (including wall hits with no attacker
    and debris damage), `kos` counts cars this car disabled, and
    `total = dealt - taken + 25*kos`. Diff successive snapshots for a per-step reward,
    or reward `total` directly. It is a pure observer — human points, scrap and popups
    are unchanged.
  - `setInput(action|null)` — action space `{throttle:-1..1, steer:-1..1,
    brake, handbrake, boosting}` (`Partial`, defined fields replace device
    input; `null` clears back to keyboard/gamepad/touch).
  - `teleportPlayer(x, z, yaw?)` — move the player car (velocity zeroed). Setup
    utility only (staging a test), not part of episode dynamics or the agent action space.
  - `setTimeScale(x)` — clamp 0.1..8 (default 1); scales countdown/racing
    simulation and physics stepping; shown as `snapshot().timeScale`.
  - `reseed(n)` / `?seed=<int>` — mulberry32 `Math.random` stream (installed
    in `src/core/utils.ts` at startup for `?seed=`). `resetEpisode(seed?)` =
    clear input override + `exitToGarage()` + `ensureAudio()` + reseed (if
    given) + `startDerby()` (car ids also reset, so id-derived AI skill
    assigns identically per spawn slot on every seeded episode; the first
    seeded reset runs one throwaway warmup derby so episode 1's seeded
    stream matches later episodes).
  - `stepSim(seconds)` — synchronous fixed stepping: advances
    `floor(seconds*60)` steps of exactly 1/60 s (clamped to ≥0, at most 1200
    steps per call) by calling the same `stepGame(1/60)` the rAF loop drives,
    then returns `snapshot()`. Independent of `timeScale` and of rAF — a call
    runs in one synchronous JS turn, so no frame can interleave. In garage
    mode it is a no-op returning the current snapshot.
  - `setHeadless(on)` — toggle the `?headless` fast mode at runtime.

  Fixed-step semantics & determinism: the countdown/racing/finished sim only
  ever advances in exact 1/60 s `stepGame` steps. The rAF path feeds
  `rawDt*timeScale` into an accumulator and runs whole steps out of it
  (capped per frame, excess dropped — the old low-fps slow-down behaviour;
  at 60 fps / timeScale 1 it is exactly one step per frame, as before), so
  *human* play through rAF remains frame-timing dependent: how many steps
  run between two observations depends on wall-clock frame times. The
  `stepSim` path is the reproducible one: same seed (`resetEpisode(seed)` or
  `?seed=`) + same input sequence applied per step + stepping only via
  `stepSim` gives identical trajectories regardless of frame timing
  (verified headlessly: repeated `resetEpisode(7)` + `setInput({throttle:1})`
  + `stepSim(2.0)` and `stepSim(8.0)` runs matched exactly — max abs
  deviation 0.0 at snapshot 3dp for player pos/vel/damage and every car's
  pos/vel/damage/points). Two caveats for exact reproducibility: (1) do the
  stepping synchronously — `setInput` + `stepSim` + `snapshot` (or the whole
  episode) inside one CDP `Runtime.evaluate`; between separate evaluates the
  rAF accumulator also steps the sim a wall-clock-dependent number of times;
  (2) for collision-heavy episodes, let the recorded impact samples finish
  loading first (`audioState().samplesPending === false`, waiting in the
  garage where no sim time passes), since sampled vs synthesized impact
  audio consumes the seeded stream differently. Headless skipping
  (render/HUD/engine+skid) measured ≈1.5× faster than rendering-on for a
  synchronous `stepSim(10)` in headless Chrome, on top of saving all
  between-step rendering.

  Typical RL loop (one CDP `Runtime.evaluate`, `awaitPromise` +
  `returnByValue`; the episode loop itself is synchronous):

  ```js
  const sm = window.__steelMoney;
  while (sm.audioState()?.samplesPending) await new Promise(r => setTimeout(r, 50));
  sm.setHeadless(true);
  sm.resetEpisode(7);                       // seeded countdown starts
  sm.setInput({ throttle: 1, steer: 0 });
  sm.stepSim(4);                            // fast-forward through countdown
  const trajectory = [];
  for (let i = 0; i < 360; i++) {           // 6 s of racing, 1 step per action
    const obs = sm.snapshot();
    if (!obs.player || obs.mode !== 'racing') break;
    const d = Math.atan2(Math.sin(obs.headingToCenter - obs.player.heading),
                         Math.cos(obs.headingToCenter - obs.player.heading));
    sm.setInput({ throttle: 1, steer: Math.max(-1, Math.min(1, d)) }); // <-- agent action
    trajectory.push(sm.stepSim(1 / 60));
  }
  trajectory[trajectory.length - 1];        // final observation
  ```

## Agent page (training API + live drivers)

`agent.html` is the same game plus the agent layer (`src/agent/`): an
external training API and in-page script/ONNX drivers that can drive any car
seat. Serve the dev build and open `http://localhost:5173/agent.html` (no
`?debug` flag needed — the debug surface attaches on this page). It registers
`trainReset(seed?, opts?)` / `trainStep(action, opts?)` on
`window.__steelMoney`: a 128×96 RGB frame (plus base64), the fixed 46-float
observation vector, and the per-step reward delta, with save-isolated episode
reset. The panel (top-right) loads an `.onnx` model + optional manifest,
starts/stops the drivers, and resumes after a keyboard takeover. The full
contract — action mapping, vector spec, manifest format, and the game seams —
is frozen in [docs/agent-api.md](docs/agent-api.md); the game page itself
ships none of this code.

## Architecture (FAANG-style SRP + KISS)

One responsibility per module. Shared mutable game state lives in exactly one
place (`src/core/state.ts`, the `S` object) so modules never form circular
import spaghetti — they import *down* the tree only.

```
index.html                  markup + CSS only (no game logic)
src/
  main.ts                   bootstrap + frame loop orchestration only
  core/
    utils.ts                pure helpers ($, clamp, lerp, rand, seededRand)
    parts.ts                static catalog: bodies/engines/drives/bumpers/cages/tires/paints
    save.ts                 the only localStorage reader/writer
    state.ts                the single shared state object `S`
    stats.ts                config -> stats (mass, hp, grip, armor, forces)
    types.ts                shared domain types (Car, GameState, SaveData, parts)
  three/
    renderer.ts             WebGL renderer + camera + resize (?lowfx, studio env)
    postprocessing.ts       EffectComposer: bloom -> grade -> OutputPass (?lowfx bypass)
    textures.ts             procedural canvas textures
    meshKit.ts              shared materials + box/tube primitives
    carMesh.ts              car meshes from parts (front = -Z): panel poses, vertex
                            deformation, axles/driveshaft/diffs per drivetrain
    garageScene.ts          garage environment + showcase car/turntable
    arenaScene.ts           mud-ring environment (visuals only; loads web wrecks/stacks)
    crowd.ts                GLB crowd chunk + trackside clones + baked fans
    particles.ts            pooled sparks/dust/debris (no gameplay knowledge)
  physics/
    world.ts                cannon-es world: ground, walls, ramp, materials
    vehicles.ts             RaycastVehicle cars, drive forces, mesh sync (incl. axles)
    damage.ts               panel + scalar damage/scoring/kills, detachments, smoke & fire
    impactMath.ts           pure SI impact math (predictor used by crashlab/?debug)
    collisionCapture.ts     ?debug measured-vs-predicted Δv episode records
  audio/audioEngine.ts      WebAudio engine/skid/crowd + recorded CC0 impact samples
  game/
    ai.ts                   pure-pursuit AI: targeting, steering/throttle decisions
    input.ts                keyboard/touch state -> drive intent
    cameraRig.ts            garage orbit + chase/hood cams, shake, FOV kick
    race.ts                 race lifecycle: countdown, finish, rankings, payouts
  ui/
    builder.ts              garage builder UI (tabs, cards/deltas, paint, stats, shop)
    hud.ts                  derby HUD, feed, popups, standings, minimap, toast
public/assets/              runtime files Vite copies to dist/ (URLs stay assets/...)
  crowd/crowd_chunk.glb     Blender-built crowd chunk (tools/blender/make_crowd.py)
  web/cars|crowd|props/     CC0/CC-BY GLBs — see ASSETS.md for licences/credits
  audio/                    recorded CC0 crash samples (tools/audio/prep_samples.py)
tools/blender/
  make_crowd.py             builds public/assets/crowd/crowd_chunk.glb
  bake_man.py               bakes static crowd fans from the rigged Quaternius Man
```

Dependency rule: `core` ← everything; `three`/`physics`/`audio` are leaf
concerns; `game`/`ui` sit on top; `main.ts` wires it all together with small
hook objects (dependency injection) instead of modules calling each other
sideways.

### How the modules talk

- **Shared state via `S`:** modules import the single mutable object from
  `core/state.ts` and read/write it directly (`S.mode` is
  `garage | countdown | racing | finished`, plus `S.cfg`, `S.cars`,
  `S.playerCar`, `S.world`, timers…). Persistence still goes only through
  `core/save.ts` (`persist()`); `S.save`/`S.cfg` point at that save.
- **Hooks injected by `main.ts`:** `main.ts` is the composition root. When a
  module needs to trigger something outside itself, `main.ts` passes a small
  hook object in rather than the module importing back up — e.g.
  `initRace({ rig, resetInput })`,
  `wireGarageUI({ onStartDerby, onToggleSound, onExitToGarage })`, and
  `bindInput({ onCameraToggle, onResetCar, onHorn, onMuteToggle, onEscape })`.
  Those hooks are then called on UI/key events.
- **No upward imports:** nothing imports `src/main.ts`. To extend the game,
  put truly shared mutable state on `S`, persistence in `save.ts`, and wire
  any new cross-module callback through a `main.ts` hook.

## Gameplay systems

- **Builder with real consequences** — body, engine, drivetrain (RWD/FWD/AWD),
  front/rear bumpers, cage, tires, plus paint/accent/rust/name/number
  (`src/ui/builder.ts`, catalog in `src/core/parts.ts`). Each part card shows
  spec text and stat deltas vs the fitted part (Δmass always, plus the
  category stat: armor / hp / accel / handling / tire durability); unowned
  parts cost scrap earned in the ring. `computeStats()` (`src/core/stats.ts`)
  turns the config into mass, power, grip, armor and damage multipliers that
  feed the physics directly. Opponent count is selectable in the garage (5/8/11).
- **Economy (scrap)** — new saves start with 500 scrap (existing saves keep
  their banked scrap/owned parts; prices are read at runtime). Paid parts use
  three price tiers only (150/300/450 scrap). A finished race pays
  `round(points*0.4) + 200` per KO `+ 500/200/50` for 1st / top-3 / other
  places, and repair costs 3 scrap per point of last-race damage (max 300).
  Sizing from a measured seed-7 race (player parked): at 60 sim-s AI points
  were median 473 / winner 1714; over the full 180 s race the AI median was
  1428 points, i.e. a mid-table finish earns roughly 550–900 scrap and a
  typical win (~2000 points, 1 KO) about 1500 scrap.
- **Rigid-body physics** — cannon-es `RaycastVehicle` per car (steering,
  suspension), engine force applied to the driven wheels only, impulse
  collisions, momentum.
- **Panel damage + deformation** — on top of the scalar body/engine/tire
  damage, 12 named panels (nose, hood, fenders, doors, roof, rear, four wheel
  panels) accumulate falloff-weighted damage from the contact point
  (`src/physics/damage.ts`). Hits at ≥3 m/s also add permanent, cumulative
  vertex dents: depth is derived from impact kinetic energy (E = ½μv², μ =
  reduced mass) against panel thickness/area, applied with a cosine falloff
  and recomputed normals (`deformCar()` in `src/three/carMesh.ts`). Panels
  pose visually (hood/trunk lift, door bulge/tilt, roof drop, bumper/fender
  slide, glass whitening, tire deflate), and bumpers shed at panelDamage ≥75 /
  doors ≥88 with a debris burst — wheels never detach (physics owns their
  transforms; they only deflate).
- **Mechanical damage effects** — falling engine condition tapers power and
  top speed and eventually cooks the engine (smoke, then fire; 100% damage =
  disabled). Heavy nose damage cuts steering lock, uneven tire/wheel-panel
  damage pulls the steering, tires below 25 condition drop into a low-grip
  tier, a caved-in driver door saps throttle, and rear panel damage loosens
  the tail (`src/physics/vehicles.ts`). Front, reverse and side (T-bone) hits
  score bonus points and bank boost.
- **Axles & driveshaft** — axle tubes span the live wheel transforms every
  frame (`syncCarMesh()` → `updateAxles()`); a differential pumpkin sits on
  each driven axle (larger transaxle diff on FWD), and RWD/AWD cars get a
  connecting driveshaft (`src/three/carMesh.ts`).
- **AI** — pure-pursuit steering from the bicycle model (κ = 2·sinα/Ld,
  δ = atan(κ·wheelbase), lookahead scaled by a per-car reaction budget),
  aimed at the target's nearest corner with a time-to-intercept lead. Pace is
  capped by a friction budget (cornering a_lat = v²κ within μ·g) and a
  stopping-distance check against non-target cars ahead; continuous
  separation bends the aim point away from traffic (`src/game/ai.ts`).
  Personas: aggressor (fast retargeting), hunter (locks the player when
  close), bully (finishes the most-damaged car), survivor (plays safe when
  hurt). Per-car skill (0.82–1.05) scales pace, steering and rack rate; stuck
  cars run a reversing escape swing, wall proximity blends the aim to centre,
  and the final minute adds pressure and boost.
- **Crowd** — the Blender-built chunk (`public/assets/crowd/crowd_chunk.glb`, from
  `tools/blender/make_crowd.py`) is cloned across the grandstand and the
  south trackside fence, with per-figure bob/sway in the vertex shader; if
  the GLB fails to load, the stand keeps its procedural crowd-texture plane.
  Trackside also gets Blender-baked static fans
  (`public/assets/web/crowd/man_clapping_static.glb` / `man_idle_static.glb`, via
  `tools/blender/bake_man.py`) interleaved with the chunk figures
  (`src/three/crowd.ts`).
- **Web scenery assets** — a subset of the GLBs in `public/assets/web/` is loaded in
  the arena with silent fallbacks to the procedural scenery: two Quaternius
  wreck cars, the Quaternius Wheels Stack (replacing the procedural corner
  tire stacks), and the baked static fans above. Sources are CC0/CC-BY;
  per-file licences and the required CC-BY credit lines are in
  [ASSETS.md](ASSETS.md).
- **Audio** — WebAudio in `src/audio/audioEngine.ts`: synthesized engine
  (oscillators + exhaust rasp, idle lope that fades with rpm, boost-lift
  backfire crackle), skid noise while sliding, looping crowd swell with
  cheers, horn, clicks. Impacts play recorded CC0 crash/thud/glass samples
  (`public/assets/audio/`, sources in [ASSETS.md](ASSETS.md) §10) over a quiet
  synthesized sub-thump, falling back to fully synthesized hits until the
  samples decode. A shelf + fast limiter (with makeup trim) runs before the
  destination so pile-ups squash instead of clipping.
- **Post-processing** — `EffectComposer` chain: subtle `UnrealBloomPass`, then
  a single grade pass (S-curve, teal/orange split-tone, vignette, animated
  grain), then `OutputPass` (ACES tone mapping + sRGB)
  (`src/three/postprocessing.ts`). It runs over both garage and arena; the
  `?lowfx` bypass renders directly with zero composer cost.

## Research docs

- [BEAMNG_RESEARCH.md](BEAMNG_RESEARCH.md) — how BeamNG's soft-body damage
  works, and which parts of it were adapted here (vertex dents, detachments)
  vs deliberately not (no soft-body engine swap).
- [NPC_AI_RESEARCH.md](NPC_AI_RESEARCH.md) — the derivations behind the AI
  control constants (pure pursuit, friction-limited speed caps, intercept
  aiming, separation/braking).
- [ASSETS.md](ASSETS.md) — scouting log for `public/assets/web/`: source, licence,
  scale and verdict per file, including the CC-BY credit lines required where
  an asset is used.

## Manual test checklist

Run `npm run dev`, then:

- [ ] **Garage loads:** showcase car, scrap pill, builder and stats panels.
- [ ] **Tabs:** Chassis / Engine / Armor / Paint / All filter only their
  sections (All shows everything).
- [ ] **Buy a part:** an unowned part deducts scrap, marks owned/selected,
  and updates the showcase + stats panel; with too little scrap it toasts
  "Not enough scrap…" and changes nothing. Reload — the choice persists.
- [ ] **Start derby:** Start derby → 3-2-1-GO countdown, HUD appears,
  opponents (5/8/11 per the garage selector) spawn and drive off.
- [ ] **Drive:** W accelerates, A/D steer, S brakes then reverses, Space
  spins, Shift boosts while GAS/W is held (once boost is banked), C swaps
  chase/hood cam, R rights the car, H honks, M mutes; in the garage, H hides
  the UI instead. On touch screens, the GAS/REV/SPIN/◀▶/BOOST buttons do the same.
- [ ] **Crash damage:** a solid hit drops BODY/ENGINE/TIRES bars, dents and
  crumples panels, flashes damage, and scores points/feed entries; heavy
  damage brings smoke, then fire, shed bumpers/doors, and 100% disables the car.
- [ ] **Finish / exit:** when you're wrecked, last car rolling, or the
  3:00 timer ends, results show finish/points/cars disabled/scrap earned.
  Race again restarts; Back to garage (or Esc mid-race) returns to the garage
  with scrap banked and damage carried into the Condition / Repair panel.

## Lint & typecheck

```bash
npm install && npm run lint && npm run typecheck && npm run crashlab
```

Correctness-only ESLint 9 gate (`eslint.config.js`, `npm run lint` =
`eslint src tools/crashlab.ts`, TypeScript parsed via typescript-eslint) —
`no-undef`, `no-var`, `no-dupe-keys`, `no-unreachable` as errors,
`no-unused-vars`/`eqeqeq`/`prefer-const`/`no-empty` as warnings, and no style
rules. `npm run typecheck` is strict `tsc --noEmit` over `src/` (domain
types in `src/core/types.ts`), and `npm run crashlab` runs the headless
impact-math checks (`tools/crashlab.ts` via tsx). `npm run build` typechecks
then produces the Vite production build in `dist/`.
