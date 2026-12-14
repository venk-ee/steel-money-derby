import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { S } from './core/state';
import { save } from './core/save';
import { createRendererAndCamera, isLowFx } from './three/renderer';
import { createPostStack } from './three/postprocessing';
import { garageScene, refreshShowcase, rotateShowcase, animateGarage, frameShowcase } from './three/garageScene';
import { arenaScene } from './three/arenaScene';
import { updateParticles, spawnDust, resetParticles } from './three/particles';
import { updateCrowd } from './three/crowd';
import { applyDrive, syncCarMesh, frontVector, resetCarUpright } from './physics/vehicles';
import { updateDamageFx, updateDebrisInteractions, getRewardState } from './physics/damage';
import { flushCollisionCapture, getCaptureRecords } from './physics/collisionCapture';
import { updateAI, applyFlipDeath } from './game/ai';
import { bindInput, readPlayerInput, resetInput, keys, setInputOverride } from './game/input';
import type { PlayerInput, SteelMoneySnapshot } from './game/input';
import { clamp, reseedRandom } from './core/utils';
import { yawForDir } from './physics/world';
import type { Car, PanelDamage } from './core/types';
import { createCameraRig } from './game/cameraRig';
import { initRace, startDerby, exitToGarage, updateCountdown, checkEndConditions } from './game/race';
import { populateOptions, refreshSelections, buildStatBars, updateStatsPanel, wireGarageUI, bindBuilderTabs, bindRandomBuild, bindPanelToggle } from './ui/builder';
import { updateHUD, drawMinimap, tickDamageFlash, toast } from './ui/hud';
import { ensureAudio, setSound, playHorn, updateEngineSound, updateSkid, getAudioDebugState } from './audio/audioEngine';

const { renderer, camera } = createRendererAndCamera();
const rig = createCameraRig(camera, renderer.domElement);
const post = createPostStack(renderer, { enabled: !isLowFx() });
let lastScene: THREE.Scene | null = null;

initRace({ rig, resetInput });
const leaveToGarage = () => { exitToGarage(); frameShowcase(camera, rig.controls); };
wireGarageUI({
  onStartDerby: () => { setTrainingPause(false); startDerby(); },
  onToggleSound: () => { ensureAudio(); setSound(!save.sound); },
  onExitToGarage: leaveToGarage,
});
bindInput({
  onCameraToggle: () => {
    if (S.mode !== 'racing' && S.mode !== 'countdown') return;
    ensureAudio();
    toast(rig.toggleMode());
  },
  onResetCar: () => { if (S.playerCar && S.mode === 'racing') resetCarUpright(S.playerCar); },
  onHorn: () => { if (S.mode === 'racing' || S.mode === 'countdown') { ensureAudio(); playHorn(); } },
  onMuteToggle: () => { ensureAudio(); setSound(!save.sound); },
  onEscape: () => {
    const help = document.getElementById('helpModal');
    if (help && !help.classList.contains('hidden')) help.classList.add('hidden');
    else if (S.mode === 'racing' || S.mode === 'countdown') leaveToGarage();
  },
});

populateOptions();
buildStatBars();
refreshSelections();
bindBuilderTabs();
bindRandomBuild();
bindPanelToggle();
updateStatsPanel();
setSound(save.sound !== false);
refreshShowcase(camera, rig.controls);
toast('Steel Money garage. Fit your parts, then start the derby.');

// ?debug sandbox helpers: plain JSON-safe snapshot, input override, teleport.
// Debug time scale (default 1): scales countdown/racing dt and physics stepping.
let timeScale = 1;
// Fixed simulation step (s): every stepGame() call advances exactly this much
// sim time. The rAF accumulator and __steelMoney.stepSim() both drive stepGame
// at STEP_DT, so stepSim stepping is independent of frame timing.
const STEP_DT = 1 / 60;
// Headless RL mode (?headless flag or __steelMoney.setHeadless()): simulation
// still steps via the accumulator / stepSim, but rendering, HUD DOM updates
// and engine/skid audio updates are skipped.
let headless = typeof location !== 'undefined' && new URLSearchParams(location.search).has('headless');
// Training pause (agent page): while on, animate() does not step the sim, so
// an external caller (Python/CDP) stepping via stepSim between separate calls
// gets no uncommanded rAF steps. Set by the training adapter's reset, cleared
// on live panel Start / garage Start. Defaults off: human play is unchanged.
let trainingPause = false;
let playerBoosting = false; // latest inp.boosting from readPlayerInput (snapshot observability)
function r3(n: number): number { return Math.round(n * 1000) / 1000; }
function panelDamageSnapshot(pd: PanelDamage | null): PanelDamage | null {
  return pd ? {
    nose: r3(pd.nose), hood: r3(pd.hood), fenderFL: r3(pd.fenderFL), fenderFR: r3(pd.fenderFR),
    doorL: r3(pd.doorL), doorR: r3(pd.doorR), roof: r3(pd.roof), rear: r3(pd.rear),
    wheelFL: r3(pd.wheelFL), wheelFR: r3(pd.wheelFR), wheelRL: r3(pd.wheelRL), wheelRR: r3(pd.wheelRR),
  } : null;
}
function upYSnapshot(q: THREE.Quaternion): number { return r3(1 - 2 * (q.x * q.x + q.z * q.z)); } // Y of rotated (0,1,0)
function snapshot(): SteelMoneySnapshot {
  const cars: SteelMoneySnapshot['cars'] = S.cars.map((c) => ({
    id: c.id,
    isPlayer: c.isPlayer,
    alive: c.alive,
    pos: [r3(c.body.position.x), r3(c.body.position.y), r3(c.body.position.z)],
    vel: [r3(c.body.velocity.x), r3(c.body.velocity.y), r3(c.body.velocity.z)],
    damage: r3(c.damage),
    panelDamage: panelDamageSnapshot(c.panelDamage),
    upY: upYSnapshot(c.group.quaternion),
    points: r3(c.points),
    kos: c.kos,
    name: c.name,
  }));
  const carsAlive = S.cars.filter((c) => c.alive).length;
  const p = S.playerCar;
  let player: SteelMoneySnapshot['player'] = null;
  let nearestOpponent: SteelMoneySnapshot['nearestOpponent'] = null;
  let centerDist: SteelMoneySnapshot['centerDist'] = null;
  let headingToCenter: SteelMoneySnapshot['headingToCenter'] = null;
  if (p && p.body) {
    const fwd = p.body.quaternion.vmult(new CANNON.Vec3(0, 0, -1)); // car front = -Z
    const px = p.body.position.x, pz = p.body.position.z;
    const rew = getRewardState(p);
    player = {
      id: p.id,
      alive: p.alive,
      pos: [r3(px), r3(p.body.position.y), r3(pz)],
      vel: [r3(p.body.velocity.x), r3(p.body.velocity.y), r3(p.body.velocity.z)],
      fwdSpeed: r3(p.fwdSpeed),
      speedMph: r3(p.speedMph),
      gear: S.lastGear,
      heading: r3(yawForDir(fwd.x, fwd.z)),
      damage: r3(p.damage),
      panelDamage: panelDamageSnapshot(p.panelDamage),
      upY: upYSnapshot(p.group.quaternion),
      wheelsOnGround: p.vehicle.numWheelsOnGround,
      boosting: playerBoosting,
      engineCond: r3(p.engineCond),
      tires: p.tires.map(r3),
      boost: r3(p.boost),
      points: r3(p.points),
      kos: p.kos,
      aliveCount: carsAlive,
      reward: { total: r3(rew.total), dealt: r3(rew.dealt), taken: r3(rew.taken), kos: rew.kos },
    };
    centerDist = r3(Math.hypot(px, pz));
    headingToCenter = r3(yawForDir(-px, -pz));
    let bestDist = Infinity;
    for (const c of S.cars) {
      if (c === p || !c.alive || !c.body) continue;
      const dx = c.body.position.x - px;
      const dz = c.body.position.z - pz;
      const dist = Math.hypot(dx, dz);
      if (dist < bestDist) {
        bestDist = dist;
        const rvx = c.body.velocity.x - p.body.velocity.x;
        const rvz = c.body.velocity.z - p.body.velocity.z;
        const closingSpeed = dist > 0 ? -((dx * rvx + dz * rvz) / dist) : 0;
        nearestOpponent = { id: c.id, relPos: [r3(dx), r3(dz)], dist: r3(dist), closingSpeed: r3(closingSpeed) };
      }
    }
  }
  return {
    mode: S.mode,
    raceTime: r3(S.raceTime),
    raceTimer: r3(S.raceTimer),
    opponents: S.opponents,
    timeScale: r3(timeScale),
    headless,
    carsAlive,
    nearestOpponent,
    centerDist,
    headingToCenter,
    player,
    cars,
  };
}
function setInput(o: Partial<PlayerInput> | null) {
  setInputOverride(o);
}
function teleportPlayer(x: number, z: number, yaw?: number) {
  const p = S.playerCar;
  if (!p || !p.body) return;
  const y = p.body.position.y;
  p.body.position.set(x, y, z);
  p.body.velocity.set(0, 0, 0);
  p.body.angularVelocity.set(0, 0, 0);
  if (yaw !== undefined && Number.isFinite(yaw)) {
    // Yaw about Y; 0 faces -Z (yawForDir(0,-1) === 0).
    p.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    p.body.interpolatedQuaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
  }
  p.body.interpolatedPosition.set(x, y, z);
  p.fwdSpeed = 0;
  p.speedMph = 0;
  if (typeof p.body.wakeUp === 'function') p.body.wakeUp();
}
function setTimeScale(x: number) {
  if (Number.isFinite(x)) timeScale = clamp(x, 0.1, 8);
}
function setHeadless(on: boolean) {
  headless = !!on;
}
function reseed(n: number) {
  if (Number.isFinite(n)) reseedRandom(Math.trunc(n));
}
// Optional external driver for opponent cars (agent page only; null = built-in AI).
let externalDriverHook: ((car: Car) => PlayerInput | null) | null = null;
export function setExternalDriverHook(fn: ((car: Car) => PlayerInput | null) | null): void {
  externalDriverHook = fn;
}
let episodeWarmed = false;
// Sim-locked FX clock (agent determinism seam): accumulated by dtSim in
// stepGame and handed to damage-FX / crowd animation, so captured frames do
// not depend on wall time. Reset per seeded episode (resetEpisode and the
// training adapter via resetSimClock). The garage path keeps wall `elapsed`.
let simElapsed = 0;
function resetSimClock(): void { simElapsed = 0; }
function resetEpisode(seed?: number) {
  trainingPause = false;
  setInputOverride(null);
  exitToGarage();
  // Create the AudioContext (its noise-buffer fill draws ~2 s of Math.random)
  // BEFORE reseeding, so first-episode audio init cannot shift the seeded
  // stream relative to later episodes: the reseed then starts exactly at
  // startDerby() on every episode. Car ids are likewise reset so per-car
  // id-derived AI skill/jitter assigns identically to each spawn slot.
  ensureAudio();
  const seedGiven = seed !== undefined && Number.isFinite(seed);
  if (seedGiven && !episodeWarmed) {
    // First derby construction in a session draws extra Math.random values
    // (THREE assigns a UUID, 4 draws, to every object it creates, and the
    // first car builds create more of them) before AI configs are picked,
    // which would shift episode 1's seeded stream vs later episodes. One
    // throwaway cycle absorbs that; steady-state episodes then match.
    episodeWarmed = true;
    startDerby();
    exitToGarage();
  }
  if (seedGiven) reseedRandom(Math.trunc(seed));
  S.carIdSeq = 0;
  // Clear cross-episode particle/debris state and restart the sim-locked FX
  // clock so a following seeded episode starts from identical state (the
  // adapter's training reset does the same via the debug surface).
  resetParticles();
  simElapsed = 0;
  startDerby();
}
const onAgentPage = typeof location !== 'undefined' && location.pathname.endsWith('agent.html');
if (S.debug || headless || onAgentPage) {
  window.__steelMoney = { S, renderer, startDerby: () => { trainingPause = false; startDerby(); }, exitToGarage, crashRecords: getCaptureRecords, audioState: getAudioDebugState, snapshot, setInput, teleportPlayer, setTimeScale, reseed, resetEpisode, stepSim, setHeadless, setTrainingPause, resetSimClock };
  ensureAudio(); // debug/headless only: start audio + sample loading at boot
}

const clock = new THREE.Clock();
const _wv = new THREE.Vector3(), _fwd = new THREE.Vector3();
let hudAcc = 0, miniAcc = 0, elapsed = 0, simAcc = 0;
function setTrainingPause(on: boolean): void {
  trainingPause = on;
  if (on) simAcc = 0; // drop any partial-step remainder so resuming live play starts clean
}

// Advances the countdown/racing/finished simulation by exactly dtSim seconds
// (callers always pass STEP_DT): countdown/race timers, player + AI drive,
// one cannon world.step, mesh sync / damage FX, debris / particles / crowd,
// end conditions, camera rig, then (unless headless) damage flash, engine /
// skid audio and HUD / minimap updates. Extracted verbatim from the old
// animate() race block, so the operation order is unchanged; the only
// changes are dt -> dtSim and the headless guards around the presentation
// calls at the end.
function stepGame(dtSim: number): void {
  if (!S.world || (S.mode !== 'countdown' && S.mode !== 'racing' && S.mode !== 'finished')) return;
  simElapsed += dtSim;
  if (S.mode === 'countdown') updateCountdown(dtSim);
  if (S.mode === 'racing') { S.raceTime += dtSim; S.raceTimer -= dtSim; }

  let boosting = false, throttleLvl = 0, engLoad = 0;
  const player = S.playerCar;
  if (player) {
    if (S.mode === 'countdown') {
      playerBoosting = false;
      applyDrive(player, 0, 0, true, false, false);
      throttleLvl = keys.up ? 0.8 : 0.18;
      engLoad = keys.up ? 0.85 : 0.15; // revving against the brake strains the engine
    } else if (S.mode === 'racing') {
      const inp = readPlayerInput(dtSim, player);
      boosting = inp.boosting;
      playerBoosting = inp.boosting;
      throttleLvl = Math.abs(inp.throttle) > 0 ? 1 : 0.3;
      engLoad = inp.boosting ? 1 : (inp.throttle > 0 ? 0.7 : 0);
      applyDrive(player, inp.throttle, inp.steer, inp.brake, inp.handbrake, inp.boosting);
    } else {
      playerBoosting = false;
      applyDrive(player, 0, 0, true, false, false);
    }
  }
  const cars = S.cars;
  for (let i = 0; i < cars.length; i++) {
    if (cars[i] === player) continue;
    const ext = externalDriverHook ? externalDriverHook(cars[i]!) : null;
    if (ext) {
      const car = cars[i]!;
      // External (agent) seats get the same drive rules as the built-in AI /
      // player paths: flipped cars die, boost needs forward throttle + charge
      // and drains, and dead cars brake locked instead of coasting on a
      // stale cached action. (Human play never installs a hook.)
      if (!car.alive) {
        applyDrive(car, 0, 0, true, false, false);
      } else {
        applyFlipDeath(car, dtSim);
        let boosting = ext.boosting;
        if (boosting && !(ext.throttle > 0 && car.boost > 1)) boosting = false;
        if (boosting) car.boost = clamp(car.boost - dtSim * 38, 0, 100);
        applyDrive(car, ext.throttle, ext.steer, ext.brake, ext.handbrake, boosting);
      }
    }
    else updateAI(cars[i]!, dtSim);
  }

  const stepDt = S.mode === 'finished' ? dtSim * 0.32 : dtSim;
  S.world.step(1 / 60, stepDt, Math.max(3, Math.ceil(stepDt * 60)));
  flushCollisionCapture();

  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    syncCarMesh(c);
    const vx = c.body.velocity.x, vz = c.body.velocity.z;
    const hv = Math.sqrt(vx * vx + vz * vz);
    c.speedMph = hv * 2.237;
    updateDamageFx(c, dtSim, simElapsed);
    if (hv > 3 && c.vehicle.numWheelsOnGround > 0) {
      c.dustAcc += dtSim * hv;
      if (c.dustAcc > 3.2) {
        c.dustAcc = 0;
        frontVector(c, _fwd);
        _wv.copy(c.group.position).addScaledVector(_fwd, -c.build.dims.wheelbase / 2);
        _wv.y = 0.3;
        spawnDust(_wv, -vx * 0.12, -vz * 0.12, 2);
      }
    }
  }
  updateDebrisInteractions(cars);
  updateParticles(dtSim);
  updateCrowd(simElapsed);
  checkEndConditions();

  rig.update(dtSim, player, boosting);
  if (!headless) {
    tickDamageFlash(dtSim);
    if (player) {
      const lvl = Math.min(1, Math.abs(player.fwdSpeed) / 30) * 0.75 + throttleLvl * 0.45;
      updateEngineSound(player.alive ? lvl : 0, player.alive ? throttleLvl : 0, engLoad);
      const skidLvl = player.vehicle.sliding ? Math.min(1, (player.speedMph || 0) / 25) : 0;
      updateSkid(skidLvl);
    }
    hudAcc += dtSim;
    if (hudAcc > 0.09) { hudAcc = 0; updateHUD(); }
    miniAcc += dtSim;
    if (miniAcc > 0.13) { miniAcc = 0; drawMinimap(); }
  }
}

// Synchronous fixed-stepping for RL agents: advances floor(seconds*60) steps
// of exactly 1/60 s (clamped to >= 0 s, at most 1200 steps per call) by
// calling stepGame(STEP_DT) in a loop, then returns snapshot(). Independent
// of timeScale and of rAF: a whole call runs inside one synchronous JS turn,
// so no rAF frame can interleave. In garage mode it is a no-op that returns
// the current snapshot. The training adapter sets trainingPause on reset, so
// the rAF loop does not advance the sim between external calls either;
// live play clears the pause (panel Start / garage Start).
function stepSim(seconds: number): SteelMoneySnapshot {
  if (S.world && (S.mode === 'countdown' || S.mode === 'racing' || S.mode === 'finished')) {
    const wanted = seconds > 0 ? Math.floor(seconds * 60) : 0;
    const steps = Math.min(1200, wanted);
    for (let i = 0; i < steps; i++) stepGame(STEP_DT);
  }
  return snapshot();
}

function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05);
  const dt = rawDt * timeScale; // ?debug time scale: countdown/racing only (garage uses rawDt)
  elapsed += rawDt;

  if (S.mode === 'garage') {
    rig.controls.update();
    if (!headless) {
      rotateShowcase(rawDt);
      animateGarage(rawDt, elapsed);
      if (lastScene !== garageScene) { lastScene = garageScene; post.setScene(garageScene); }
      post.render(garageScene, camera);
    }
    return;
  }

  // Fixed-step accumulator: feed rawDt*timeScale in, stepGame(1/60) out. The
  // per-frame cap (and dropping any remainder past it) preserves the old
  // low-fps behaviour, where world.step ran at most ceil(3*timeScale)
  // substeps per frame and the excess sim time was discarded. At 60 fps /
  // timeScale 1 this is exactly one stepGame(1/60) per frame, as before.
  if (trainingPause) {
    // External training owns stepping (stepSim): discard wall time instead of
    // injecting uncommanded steps between the caller's trainStep calls.
    simAcc = 0;
  } else {
    simAcc += dt;
    const cap = Math.max(3, Math.ceil(3 * timeScale));
    let steps = 0;
    while (simAcc >= STEP_DT && steps < cap) {
      stepGame(STEP_DT);
      simAcc -= STEP_DT;
      steps++;
    }
    if (simAcc >= STEP_DT) simAcc = 0;
  }
  if (!headless && !trainingPause) {
    if (lastScene !== arenaScene) { lastScene = arenaScene; post.setScene(arenaScene); }
    post.render(arenaScene, camera);
  }
}
window.__gameBooted = true;
document.getElementById('loadFail')?.classList.add('hidden');
animate();
