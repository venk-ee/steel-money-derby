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

ES modules + CDN imports need a local server (opening via `file://` will be
blocked by CORS):

```bash
python3 -m http.server 8765
# open http://localhost:8765
```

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

Touch devices (`pointer:coarse`) get on-screen buttons (`#touchUI` in
`index.html`, bound to the same key state in `src/game/input.js`): ◀ ▶ steer,
GAS (W), REV (S), SPIN (Space), BOOST (Shift) — hold GAS + BOOST to boost.

## Debug & low-end mode

Append a flag to the dev-server URL — presence is enough, and flags combine
(`?lowfx&debug`):

- `?lowfx` — low-end rendering: no antialiasing, `powerPreference: 'low-power'`,
  pixel ratio 1, shadows disabled, the PMREM studio environment skipped, and
  the post-processing stack bypassed (direct render)
  (`src/three/renderer.js`, `src/three/postprocessing.js`, wired in `src/main.js`).
- `?debug` — exposes `window.__steelMoney = { S, startDerby, exitToGarage }`
  (`src/main.js`) for the browser console, e.g. inspect
  `__steelMoney.S.mode` / `.cars` / `.playerCar`, or jump straight in and out
  with `__steelMoney.startDerby()` / `__steelMoney.exitToGarage()`.

## Architecture (FAANG-style SRP + KISS)

One responsibility per module. Shared mutable game state lives in exactly one
place (`src/core/state.js`, the `S` object) so modules never form circular
import spaghetti — they import *down* the tree only.

```
index.html                  markup + CSS only (no game logic)
src/
  main.js                   bootstrap + frame loop orchestration only
  core/
    utils.js                pure helpers ($, clamp, lerp, rand, seededRand)
    parts.js                static catalog: bodies/engines/drives/bumpers/cages/tires/paints
    save.js                 the only localStorage reader/writer
    state.js                the single shared state object `S`
    stats.js                config -> stats (mass, hp, grip, armor, forces)
  three/
    renderer.js             WebGL renderer + camera + resize (?lowfx, studio env)
    postprocessing.js       EffectComposer: bloom -> grade -> OutputPass (?lowfx bypass)
    textures.js             procedural canvas textures
    meshKit.js              shared materials + box/tube primitives
    carMesh.js              car meshes from parts (front = -Z): panel poses, vertex
                            deformation, axles/driveshaft/diffs per drivetrain
    garageScene.js          garage environment + showcase car/turntable
    arenaScene.js           mud-ring environment (visuals only; loads web wrecks/stacks)
    crowd.js                GLB crowd chunk + trackside clones + baked fans
    particles.js            pooled sparks/dust/debris (no gameplay knowledge)
  physics/
    world.js                cannon-es world: ground, walls, ramp, materials
    vehicles.js             RaycastVehicle cars, drive forces, mesh sync (incl. axles)
    damage.js               panel + scalar damage/scoring/kills, detachments, smoke & fire
  audio/audioEngine.js      WebAudio engine/skid/crowd + recorded CC0 impact samples
  game/
    ai.js                   pure-pursuit AI: targeting, steering/throttle decisions
    input.js                keyboard/touch state -> drive intent
    cameraRig.js            garage orbit + chase/hood cams, shake, FOV kick
    race.js                 race lifecycle: countdown, finish, rankings, payouts
  ui/
    builder.js              garage builder UI (tabs, cards/deltas, paint, stats, shop)
    hud.js                  derby HUD, feed, popups, standings, minimap, toast
assets/
  crowd/crowd_chunk.glb     Blender-built crowd chunk (tools/blender/make_crowd.py)
  web/cars|crowd|props/     CC0/CC-BY GLBs — see ASSETS.md for licences/credits
tools/blender/
  make_crowd.py             builds assets/crowd/crowd_chunk.glb
  bake_man.py               bakes static crowd fans from the rigged Quaternius Man
```

Dependency rule: `core` ← everything; `three`/`physics`/`audio` are leaf
concerns; `game`/`ui` sit on top; `main.js` wires it all together with small
hook objects (dependency injection) instead of modules calling each other
sideways.

### How the modules talk

- **Shared state via `S`:** modules import the single mutable object from
  `core/state.js` and read/write it directly (`S.mode` is
  `garage | countdown | racing | finished`, plus `S.cfg`, `S.cars`,
  `S.playerCar`, `S.world`, timers…). Persistence still goes only through
  `core/save.js` (`persist()`); `S.save`/`S.cfg` point at that save.
- **Hooks injected by `main.js`:** `main.js` is the composition root. When a
  module needs to trigger something outside itself, `main.js` passes a small
  hook object in rather than the module importing back up — e.g.
  `initRace({ rig, resetInput })`,
  `wireGarageUI({ onStartDerby, onToggleSound, onExitToGarage })`, and
  `bindInput({ onCameraToggle, onResetCar, onHorn, onMuteToggle, onEscape })`.
  Those hooks are then called on UI/key events.
- **No upward imports:** nothing imports `src/main.js`. To extend the game,
  put truly shared mutable state on `S`, persistence in `save.js`, and wire
  any new cross-module callback through a `main.js` hook.

## Gameplay systems

- **Builder with real consequences** — body, engine, drivetrain (RWD/FWD/AWD),
  front/rear bumpers, cage, tires, plus paint/accent/rust/name/number
  (`src/ui/builder.js`, catalog in `src/core/parts.js`). Each part card shows
  spec text and stat deltas vs the fitted part (Δmass always, plus the
  category stat: armor / hp / accel / handling / tire durability); unowned
  parts cost scrap earned in the ring. `computeStats()` (`src/core/stats.js`)
  turns the config into mass, power, grip, armor and damage multipliers that
  feed the physics directly. Opponent count is selectable in the garage (5/8/11).
- **Rigid-body physics** — cannon-es `RaycastVehicle` per car (steering,
  suspension), engine force applied to the driven wheels only, impulse
  collisions, momentum.
- **Panel damage + deformation** — on top of the scalar body/engine/tire
  damage, 12 named panels (nose, hood, fenders, doors, roof, rear, four wheel
  panels) accumulate falloff-weighted damage from the contact point
  (`src/physics/damage.js`). Hits at ≥3 m/s also add permanent, cumulative
  vertex dents: depth is derived from impact kinetic energy (E = ½μv², μ =
  reduced mass) against panel thickness/area, applied with a cosine falloff
  and recomputed normals (`deformCar()` in `src/three/carMesh.js`). Panels
  pose visually (hood/trunk lift, door bulge/tilt, roof drop, bumper/fender
  slide, glass whitening, tire deflate), and bumpers shed at panelDamage ≥75 /
  doors ≥88 with a debris burst — wheels never detach (physics owns their
  transforms; they only deflate).
- **Mechanical damage effects** — falling engine condition tapers power and
  top speed and eventually cooks the engine (smoke, then fire; 100% damage =
  disabled). Heavy nose damage cuts steering lock, uneven tire/wheel-panel
  damage pulls the steering, tires below 25 condition drop into a low-grip
  tier, a caved-in driver door saps throttle, and rear panel damage loosens
  the tail (`src/physics/vehicles.js`). Front, reverse and side (T-bone) hits
  score bonus points and bank boost.
- **Axles & driveshaft** — axle tubes span the live wheel transforms every
  frame (`syncCarMesh()` → `updateAxles()`); a differential pumpkin sits on
  each driven axle (larger transaxle diff on FWD), and RWD/AWD cars get a
  connecting driveshaft (`src/three/carMesh.js`).
- **AI** — pure-pursuit steering from the bicycle model (κ = 2·sinα/Ld,
  δ = atan(κ·wheelbase), lookahead scaled by a per-car reaction budget),
  aimed at the target's nearest corner with a time-to-intercept lead. Pace is
  capped by a friction budget (cornering a_lat = v²κ within μ·g) and a
  stopping-distance check against non-target cars ahead; continuous
  separation bends the aim point away from traffic (`src/game/ai.js`).
  Personas: aggressor (fast retargeting), hunter (locks the player when
  close), bully (finishes the most-damaged car), survivor (plays safe when
  hurt). Per-car skill (0.82–1.05) scales pace, steering and rack rate; stuck
  cars run a reversing escape swing, wall proximity blends the aim to centre,
  and the final minute adds pressure and boost.
- **Crowd** — the Blender-built chunk (`assets/crowd/crowd_chunk.glb`, from
  `tools/blender/make_crowd.py`) is cloned across the grandstand and the
  south trackside fence, with per-figure bob/sway in the vertex shader; if
  the GLB fails to load, the stand keeps its procedural crowd-texture plane.
  Trackside also gets Blender-baked static fans
  (`assets/web/crowd/man_clapping_static.glb` / `man_idle_static.glb`, via
  `tools/blender/bake_man.py`) interleaved with the chunk figures
  (`src/three/crowd.js`).
- **Web scenery assets** — a subset of the GLBs in `assets/web/` is loaded in
  the arena with silent fallbacks to the procedural scenery: two Quaternius
  wreck cars, the Quaternius Wheels Stack (replacing the procedural corner
  tire stacks), and the baked static fans above. Sources are CC0/CC-BY;
  per-file licences and the required CC-BY credit lines are in
  [ASSETS.md](ASSETS.md).
- **Audio** — WebAudio in `src/audio/audioEngine.js`: synthesized engine
  (oscillators + exhaust rasp, idle lope that fades with rpm, boost-lift
  backfire crackle), skid noise while sliding, looping crowd swell with
  cheers, horn, clicks. Impacts play recorded CC0 crash/thud/glass samples
  (`assets/audio/`, sources in [ASSETS.md](ASSETS.md) §10) over a quiet
  synthesized sub-thump, falling back to fully synthesized hits until the
  samples decode. A shelf + fast limiter (with makeup trim) runs before the
  destination so pile-ups squash instead of clipping.
- **Post-processing** — `EffectComposer` chain: subtle `UnrealBloomPass`, then
  a single grade pass (S-curve, teal/orange split-tone, vignette, animated
  grain), then `OutputPass` (ACES tone mapping + sRGB)
  (`src/three/postprocessing.js`). It runs over both garage and arena; the
  `?lowfx` bypass renders directly with zero composer cost.

## Research docs

- [BEAMNG_RESEARCH.md](BEAMNG_RESEARCH.md) — how BeamNG's soft-body damage
  works, and which parts of it were adapted here (vertex dents, detachments)
  vs deliberately not (no soft-body engine swap).
- [NPC_AI_RESEARCH.md](NPC_AI_RESEARCH.md) — the derivations behind the AI
  control constants (pure pursuit, friction-limited speed caps, intercept
  aiming, separation/braking).
- [ASSETS.md](ASSETS.md) — scouting log for `assets/web/`: source, licence,
  scale and verdict per file, including the CC-BY credit lines required where
  an asset is used.

## Manual test checklist

Serve with `python3 -m http.server 8765`, then:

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

## Lint

```bash
npm install && npm run lint
```

Correctness-only ESLint 9 gate (`eslint.config.js`, `npm run lint` =
`eslint src`) — `no-undef`, `no-var`, `no-dupe-keys`, `no-unreachable` as
errors, `no-unused-vars`/`eqeqeq`/`prefer-const`/`no-empty` as warnings, and
no style rules.
