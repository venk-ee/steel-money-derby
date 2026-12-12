# Steel Money — Agent API spec (v1)

The game and the agent layer are separate products built from this repo:

- **Game page** (`index.html`) — the normal human game. No agent code, no ONNX
  runtime, no training API. This page must stay that way.
- **Agent page** (`agent.html`) — the same game plus the agent layer
  (`src/agent/`): a training API for external frame-stepping (Python, driven by
  the user outside this repo) and live ONNX/script drivers that can drive any
  car seat while a user watches or takes over.

Dependency rule: the agent layer depends on the game; the game never imports
agent code. The only files allowed to touch game internals are the seams listed
at the end of this document, plus `src/agent/gameAdapter.ts` (the single
adapter over the game's private debug surface).

Everything in this document is the frozen v1 contract. Breaking changes bump
`OBS_SPEC_VERSION` / manifest `specVersion`; the agent panel must warn (and
refuse to run) on a spec-version mismatch.

## 1. Pages and build

- Vite multi-page build: inputs `index.html` and `agent.html`.
- `onnxruntime-web` is a dependency of the agent layer only. It must be
  loaded lazily (dynamic import inside the ONNX driver) and must not appear
  in any chunk used by `index.html`. The agent script chunk is separate.
- `agent.html` duplicates the game page markup (the game boot code requires
  the full DOM) and differs only in title and the entry script
  (`/src/agent/index.ts`), which imports the game entry (`src/main.ts`) for
  its boot side effects and then wires up the agent layer.
- The debug surface `window.__steelMoney` is attached when `?debug`,
  `?headless`, **or on the agent page** (pathname ends with `agent.html`), so
  the agent page works for end users without query flags.

## 2. Canonical action

All drivers (script, ONNX, external training loop) produce one action shape:

```ts
interface CanonicalAction {
  steer: number;      // -1..1, game convention: positive = left
  throttle: number;   // -1..1, positive = forward, negative = reverse
  boost?: number;     // 0..1, active when > 0.5
  handbrake?: number; // 0..1, active when > 0.5 (v1 drivers normally send 0)
}
```

Array form `[steer, throttle, boost?]` is accepted by the training API and
means the same thing. Mapping to the game's `PlayerInput` (pure function,
shared by every driver path):

- `steer`, `throttle` clamped to [-1, 1].
- If `throttle < -0.05` and the car's forward speed is > 0.8 m/s, emit
  `{ throttle: 0, brake: true }` (the mechanical brake — same rule as the
  human S key); otherwise `{ throttle, brake: false }`.
- `boosting = (boost ?? 0) > 0.5`; `handbrake = (handbrake ?? 0) > 0.5`.

## 3. Observation: frame

`captureFrame(carId, width, height)` renders the arena directly (no composer,
no HUD/DOM) to a render target from a stateless chase-style camera placed from
the car's body pose each call: 9.5 m behind the car's flattened forward, 3.4 m
above it, clamped inside the arena walls, looking 6 m ahead of the car at
+1.25 m height, fixed FOV 62. Output:

```ts
interface CapturedFrame {
  data: Uint8Array;   // RGB24, row-major, TOP row first, length w*h*3
  width: number;      // default 128
  height: number;     // default 96
  channels: 3;
}
```

Render-target texture colorspace is sRGB so pixel values look like the screen.
Valid sizes 32..320 per side. Capturing in garage mode or for a missing car
returns `null`.

## 4. Observation: fixed vector spec (46 floats, `OBS_SPEC_VERSION = 1`)

`buildVector(carStates, egoId, ctx)` always returns exactly 46 numbers in this
order, regardless of opponent count. Ego-frame components use the ego car's
flattened forward `F` (x,z, normalized; fallback `(0,-1)` if degenerate) and
right `R = (-F.z, F.x)`; for a displacement `d`, `fwdComp = d·F`,
`rightComp = d·R`. Closing speed for an opponent at displacement `d`
(distance `dist`) is `-((d · (vOpp - vEgo)) / dist)`, or 0 when `dist` is 0.
Opponent slots are the 3 nearest *alive* other cars, nearest first; absent
slots are all zeros.

| idx | field | definition | scale |
|---:|---|---|---|
| 0 | `egoFwdSpeed` | forward speed m/s | /30 |
| 1 | `egoSpeed` | XZ speed m/s | /30 |
| 2 | `egoDamage` | body damage 0..100 | /100 |
| 3 | `engineCond` | 0..100 | /100 |
| 4 | `boost` | 0..100 | /100 |
| 5 | `tireMin` | min tire condition | /100 |
| 6 | `tireAvg` | mean tire condition | /100 |
| 7 | `upY` | up-vector Y (1 upright, <0.25 flipped) | raw |
| 8 | `wheelsOnGround` | 0..4 | /4 |
| 9 | `alive` | ego alive | 0/1 |
| 10 | `raceTime` | seconds since GO | /180 |
| 11 | `raceTimer` | seconds remaining | /180 |
| 12 | `carsAlive` | alive count incl. ego | /12 |
| 13 | `centerDist` | distance to arena centre | /70 |
| 14 | `centerRight` | centre displacement, ego-frame right | /70 |
| 15 | `centerFwd` | centre displacement, ego-frame forward | /70 |
| 16 | `headingToCenterSin` | sin(yawToCenter − egoYaw) | raw |
| 17 | `headingToCenterCos` | cos(yawToCenter − egoYaw) | raw |
| 18 | `wallDist` | min(distance to each wall pair) | /50 |
| 19..30 | `panelDamage.*` | nose, hood, fenderFL, fenderFR, doorL, doorR, roof, rear, wheelFL, wheelFR, wheelRL, wheelRR | /100, null→0 |
| 31..35 | `opp0Right/opp0Fwd/opp0Dist/opp0Closing/opp0Present` | nearest opponent, ego frame | /50, /50, /100, /30, 0/1 |
| 36..40 | `opp1*` | second nearest | same |
| 41..45 | `opp2*` | third nearest | same |

Per-car state fed into `buildVector` comes from the adapter reading `S.cars`
directly (pos, vel, quaternion-derived heading/upY, damage, panelDamage,
engineCond, tires, boost, fwdSpeed, numWheelsOnGround, alive, isPlayer).

## 5. Training API (external, transport-agnostic)

Registered on `window.__steelMoney` by the agent entry. Transport (CDP
evaluate today, gRPC/websocket later from outside the page) is the caller's
choice; the contract is these functions and return shapes.

```ts
trainReset(seed?: number, opts?: {
  opponents?: number;                 // default: current setting (8)
  skipCountdown?: boolean;            // default true: step until mode==='racing'
  capture?: { width?: number; height?: number } | false;  // default 128x96
}): TrainResponse;

trainStep(action: CanonicalAction | [number, number, number?], opts?: {
  frameSkip?: number;                 // sim steps per call, default 4 (1/60 s each)
  capture?: { width?: number; height?: number } | false;
}): TrainResponse;                    // additionally: reward, terminated, truncated

interface TrainResponse {
  specVersion: 1;
  frame: CapturedFrame | null;
  frameBase64: string | null;         // base64 of frame.data, for JSON/CDP transports
  vector: number[];                   // exactly 46, section 4
  reward: number;                     // trainStep only: delta of reward.total this call
  terminated: boolean;                // trainStep only
  truncated: boolean;                 // always false in JS (caller applies TimeLimit)
  info: { mode: string; raceTime: number; carsAlive: number; playerAlive: boolean; frameSkip: number };
}
```

Semantics:

- `trainReset` is episode-hygienic: it restores the save fields captured at
  first use (`scrap`, `best`, `lastDamage`, and the boot opponent count) and
  persists that restore, so training never banks scrap, never carries damage
  into the next spawn, and never changes a human save. The same restore runs
  whenever a step observes `mode === 'finished'` (finish writes scrap).
- Reset replicates the game's seeded-episode sequencing (first-episode warmup
  derby, car-id reset) via the adapter, without the damage leak: `lastDamage`
  is zeroed between exit and start so the spawn engine condition is 100.
- `trainStep` applies the canonical action once, then advances exactly
  `frameSkip` fixed 1/60 s steps synchronously. `reward` is the delta of the
  game's internal (unrounded) reward total for the player car across those
  steps (`dealt − taken + 25·kos` channel). `terminated` is true when the
  player car is dead or the race mode is `finished`.
- Determinism: same seed + same action sequence driven synchronously through
  these calls reproduces identical vectors and frames. Known accepted caveat:
  in-page camera shake draws `Math.random` after hits (visual only, affects
  later seeded draws, not physics); live rAF play is wall-clock dependent by
  design, training must use these synchronous calls.
- Debug/test surface on the agent page only (not stable API):
  `window.__steelMoney.agentTest = { adapter, capture, scriptDriver, onnxDriver, agentPlayer }`.

## 6. Driver API (in-page)

```ts
interface CarObs {
  carId: number;
  frame: CapturedFrame | null;
  vector: number[];        // section 4, ego = this car
  specVersion: 1;
}
interface Driver {
  readonly name: string;
  reset(seed?: number): void;
  decide(obs: CarObs): CanonicalAction | null | Promise<CanonicalAction | null>;
}
```

- `scriptDriver`: built-in heuristic (chase nearest opponent slot 0 by
  ego-frame angle — note game steer positive is left, so steering toward a
  target to the ego's right is negative — boost when boost is banked and the
  target is ahead, pulse reverse when stuck). Stateless per decision except a
  stuck counter reset by `reset()`.
- `onnxDriver`: loads a model (section 7), implements `decide` async.
- `agentPlayer`: seat manager. Own rAF loop; while racing, every 4th rAF
  frame it builds obs per driven seat and awaits `decide`, applying the result
  via `setInput` (player seat) or the external-driver hook (opponent seats).
  Between decision ticks the last action is held. Opponent-seat actions are
  cached per car and converted with that car's forward speed. Any human
  driving keydown while the player seat is agent-driven pauses that seat
  (input override cleared) until resumed from the panel.

## 7. Model manifest + ONNX runtime

```jsonc
{
  "specVersion": 1,
  "inputs": { "image": "image", "vector": "vector" },   // omit a key if unused
  "image": { "width": 128, "height": 96, "mean": [0,0,0], "std": [255,255,255] },
  "outputs": { "action": "action" },
  "action": { "type": "continuous", "layout": ["steer", "throttle", "boost"], "boostThreshold": 0.5 }
}
```

- Tensor conventions: image input is float32 NCHW `[1,3,H,W]`, values
  `(pixel − mean) / std` per channel (defaults 0/255). Vector input is float32
  `[1,46]` in section-4 order, unscaled beyond the spec scales.
- Action output is read as float32; `layout` names each output index.
  `steer`/`throttle` are clamped to [-1,1]; `boost`/`handbrake` use their
  thresholds. Unknown layout names default to indices 0,1,2 = steer,
  throttle, boost.
- Runtime: `onnxruntime-web` (pinned npm dependency), dynamic-imported only
  inside `OnnxDriver.load`, WASM execution provider, `wasmPaths` = the
  matching-version jsDelivr CDN directory (configurable), `numThreads: 1`
  (no cross-origin-isolation requirement). Session creation is async; the
  panel reports load errors and last inference time.
- No manifest file → built-in defaults above (image `image` 128×96, vector
  `vector`, output `action`, layout steer/throttle/boost).

## 8. Panel (agent page only)

A standalone overlay mounted by the agent layer (own DOM + inline styles; no
game markup/CSS changes): player-seat driver select (Human / Script / ONNX),
`.onnx` file input + optional manifest file input (drag-and-drop of the
`.onnx` onto the page also loads it), Start/Stop agent, Resume-after-keyboard
takeover, "agents also drive opponents" toggle, status line (model loaded,
spec-version mismatch warning, last inference ms, override notice). Starting
ONNX/script requires a race: if in garage, the panel prompts to start a derby
(it does not auto-start gameplay for end users; the training API's reset is
the programmatic path).

## 9. Game-core seams (exhaustive)

Only these game files change, and only additively:

1. `src/main.ts` — add `renderer` to the `__steelMoney` debug object; attach
   the debug object also on the agent page (section 1); add the optional
   external-driver hook (`setExternalDriverHook`, default `null`) consulted
   in the AI loop before `updateAI`, applying the returned `PlayerInput` via
   `applyDrive`.
2. `src/vite-env.d.ts` — type the added debug fields (`renderer`, hook
   registration lives in `main.ts` exports).
3. `vite.config.ts` — second HTML input for `agent.html`.
4. This document + a short README pointer.

No gameplay, physics, save, or UI behavior changes. With no hook registered
and no agent page loaded, the game behaves exactly as before.

## 10. Deferred (explicitly out of scope)

- Python Gymnasium wrapper and any gRPC/websocket server (`tools/agent-server/`
  later; must reuse this contract unchanged).
- Extracting a pure sim core for multi-env-per-process; multi-env means
  multiple browser processes, one agent page each.
- Training-mode suppression of the camera-shake RNG draws (accepted caveat,
  section 5).
- Any link from the game page to the agent page (separation purity; revisit
  only on request).
