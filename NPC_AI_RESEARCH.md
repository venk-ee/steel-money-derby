# NPC Driving Research — for `src/game/ai.js`

Scope: replace bang-bang pursuit + fixed lead + constant full throttle with
geometry/physics-derived steering, speed and avoidance. Local facts used below:
wheelbase = 0.62·len (`src/three/carMesh.js`), len 4.15–5.15 m so wheelbase
2.57–3.19 m; `stats.friction` = tire.friction (4.2/6.2/7.2, `src/core/parts.js`)
× drive grip (0.90–1.18) × (0.7+0.4·handling) ≈ 3.5–9.3 (`src/core/stats.js`);
`applyDrive` road-wheel lock = lerp(0.62, 0.17, clamp(|v|/26)) rad
(`src/physics/vehicles.js`). All parameters in the implementation are derived
from these, speed, or skill — not tuned free constants.

## 1. Pure pursuit / bicycle-model steering

Pure pursuit picks a lookahead point Ld ahead on the desired path and the
constant-curvature arc through it. By the law of sines on the rear-axle →
instant-centre → lookahead triangle, R = Ld/(2·sin α) where α is the angle
from heading to the lookahead point [1][2]. The kinematic bicycle model gives
front-wheel angle δ = atan(L/R), L = wheelbase, hence

    κ = 2·sin(α)/Ld ,   δ = atan(κ·L) = atan(2·L·sin(α)/Ld)        (1)

Ld is conventionally speed-scaled, Ld = clip(K·v, Ldmin, Ldmax): small Ld
tracks tightly but oscillates, large Ld is smooth but cuts corners [1][3][4].
We set K = T_response = 0.35 s/skill (distance travelled during one
command-latency budget; worse drivers get a longer budget, i.e. lazier aims),
Ldmin = 0.8·L, Ldmax = 2.2·L so Ld always scales with the hull actually built.
The lookahead point is pos + desiredDir·Ld, so α is exactly the already
computed signed heading error to desiredDir — no new vector needed.
`applyDrive` takes normalised steer −1..1 and multiplies by its own
speed-tapered maxSteer (0.62→0.17 rad), so δ (rad) is converted with a fixed
reference STEER_REF = 0.55 rad, near the low-speed end of that lerp range:
input = clamp(δ/0.55). At speed this is deliberately conservative because
applyDrive tapers lock again on top.

## 2. Interception instead of fixed lead

Naive lead (aim at target + v·0.35 s) ignores range and closing geometry.
Proportional navigation (PN) instead commands lateral acceleration
proportional to line-of-sight rate × closing velocity, a = N·Vc·λ̇, zero when
the LOS stops rotating — i.e. already on a collision course; N≈3 is optimal
for non-manoeuvring targets under control-effort cost [5][6]. For a ground
vehicle the game-usable form is the intercept point: solve for smallest t>0

    |r + vt·t| = vOwn·t ,  r = aimPoint − pos                         (2)

a quadratic in t ((|vt|²−vOwn²)t² + 2(r·vt)t + |r|² = 0) [7]. PN and (2) agree
for constant-velocity targets (the straight-line intercept). We keep the
existing nearest-corner aim and add vt·t with t clamped to [0, 2.5] s (horizon
sanity bound: at 20 m/s that is ≤50 m of lead, arena is 84×58 m; also caps the
stationary-attacker blow-up). Fallback when no positive root exists (target
faster and fleeing): two fixed-point iterations t ← |r+vt·t|/vOwn, clamped.
vOwn is the expected speed over the leg, max(current, topSpeedMS/2) (mean
speed accelerating rest→top): current speed ≈0 at launch otherwise sends t to
the clamp and rotates the desired point sideways into the reverse triggers.

## 3. Separation, potential fields, derived braking

Khatib-style artificial potential fields repel a robot from obstacles within
a range-of-influence ρ0 with a force that grows as range closes, and boids
separation does the same agent-to-agent [8][9]. We add, per non-target
neighbour closer than bumper-touch centre distance r = (lenOwn+lenOther)/2
(sum of half-lengths), a desired-point offset away from it of
w·r with w = (1 − dEff/r)², dEff = d − closing·T_response. The (1−d/r)² form
is the gradient of a cubic repulsive potential; subtracting closing·T_response
is the distance that will be covered during the reaction budget, so fast
closers are repelled sooner/stronger — derived, not a new gain. The current
target is excluded: contact with it is the derby objective.

Longitudinally, friction-limited braking gives a = μ·g and, from
v² = 2·a·d, stopping distance d = v²/(2μg) [10][11]; reaction distance v·t
adds on top. Inverting: at bumper gap g the largest closable speed is
sqrt(2·μ·g·g_gap). We use μ = stats.friction/7 (catalog range 3.5–9.3 → μ
0.5–1.3, tyre-like; 7 ≈ nominal top tire rating), further ×0.62 when a tire
is deflated (<25), mirroring applyDrive's own damaged-tire tier, and budget
utilisation 0.85 of μg, leaving margin for damage steer-pull and contacts.
That one friction budget also caps cornering: lateral accel a_lat = v²·κ ≤
aLatMax ⇒ vAllow = sqrt(aLatMax/κ) [12]. Both caps only scale throttle down
(floor 0.25), they never reverse. The old |signed|>0.9 throttle tier is kept
as a backstop; tier, curvature cap and braking cap take the most-limiting
value rather than multiplying — same physical cause, and multiplying stalls
cars down into the low-speed reverse/escape trigger zone (measured).

## 4. Game feel: rate limits, skill, rubber-banding (honest summary)

Instant −1..1 steering snaps are the main "robotic" tell. Human steering is
rate-limited: driver models since MacAdam include anticipatory preview and
actuator delay/lag as first-order feel parameters [13]. We rate-limit the
steer input at RACK_RATE = 2.2 rad/s of road-wheel angle (÷STEER_REF to input
units) × skill, stored per car; escape steering deliberately bypasses it.
Smoothness also comes from Ld>0 itself (a proportional controller with gain
2L/Ld² [2]).

Rubber-banding scales AI skill/power with distance to the player so rivals
stay near the player; done via driver skill (earlier braking, slower corners)
it can be subtle, done crudely it feels rigged and erases earned gaps [14][15][16].
We do NOT adopt distance-to-player rubber-banding: derby has no laps, the
player is just one of 9 cars, and per-car fixed skill variance (existing
0.82–1.05) plus the existing final-minute ramp already diversify pace.
Asymmetric skill is kept and extended: skill lowers throttle cap, lengthens
T_response, adds understeer via the existing steer scale, and slows the rack.

## 5. Human-like traits already/now present

Anticipation: experienced drivers look further ahead (look-ahead fixations,
≈2 s time headway in curve driving) and plan speed before entry [17] — our
Ld and intercept lead are the mechanical analogues. Commitment/hysteresis:
Ld smoothing + rack rate limit stop frame-to-frame target oscillation;
target switching keeps existing per-persona timers. Recovery: existing
behind-target reverse and escape shuffle are preserved verbatim.

## Parameter map (implementation derivations)

| Quantity | Formula | Source of numbers |
|---|---|---|
| wheelbase L | build.dims.wheelbase (fallback 0.62·len) | carMesh.js |
| Ld | clamp(v·0.35/skill, 0.8L, 2.2L) | §1, speed+geometry |
| δ, steer | atan(2L·sinα/Ld); clamp(δ/0.55) | eq.(1); vehicles lerp(.62,.17) |
| μ, aMax | (stats.friction/7)·(tire<25?0.62:1)·9.81·0.85 | §3 friction budget |
| vAllow | sqrt(aLatMax/κ) | a_lat=v²κ≤μg·0.85 |
| intercept t | smallest t>0 root of eq.(2), clamp [0,2.5]s, vOwn=max(v,topSpeedMS/2) | §2, stats.topSpeedMS |
| separation r,w | r=(lenA+lenB)/2; w=(1−dEff/r)², dEff=d−closing·Tresp | §3 |
| braking cap | closing ≤ sqrt(2·aBrake·gap) else scale throttle | §3 |
| rack limit | Δsteer ≤ 2.2·skill·dt/0.55 | §4; escape bypass |

Risks: curvature/braking caps can make traffic passive if the friction budget
is underestimated (slicks: aMax≈3.7 m/s²); Ld saturation above ~18 m/s loses
speed scaling; intercept lead assumes current own speed (over-leads from
standstill). Mitigations: 0.25 throttle floor, target excluded from
separation/braking, existing tiers/escape/reverse unchanged.

## Sources

[1] https://thomasfermi.github.io/Algorithms-for-Automated-Driving/Control/PurePursuit.html
[2] https://github.com/YangyangFu/autonomous-driving-book/blob/main/book/3-trajectory-tracking/lateral-control/pure-pursuit.md
[3] https://pmc.ncbi.nlm.nih.gov/articles/PMC12567833/
[4] https://blogs.mathworks.com/student-lounge/2022/05/23/simulating-trajectory-tracking-controllers-for-driverless-cars
[5] https://pmc.ncbi.nlm.nih.gov/articles/PMC5754800/
[6] https://aviation.stackexchange.com/questions/101252/what-is-the-theoretical-justification-for-proportional-navigation-pn-guidanc
[7] https://github.com/Woreira/Unity-Proportional-Navigation-Collection
[8] https://ar5iv.labs.arxiv.org/html/2010.09819
[9] https://link.springer.com/article/10.1186/s13638-019-1396-2
[10] https://en.wikipedia.org/wiki/Braking_distance
[11] https://www.geeksforgeeks.org/physics/stopping-distance-formula
[12] https://wiki.purduesigbots.com/software/control-algorithms/basic-pure-pursuit
[13] https://deepblue.lib.umich.edu/bitstreams/5bbdebbe-90ac-40d5-9005-3a0cec6d980a/download
[14] https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter42_A_Rubber-Banding_System_for_Gameplay_and_Race_Management.pdf
[15] https://github.com/boscocp/game-ai-kit/blob/main/docs/concepts/racing-ai.md
[16] https://gamedeveloper.com/design/the-pure-advantage-advanced-racing-game-ai
[17] https://www.sciencedirect.com/science/article/abs/pii/S0001457514001079
