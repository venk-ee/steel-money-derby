import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { S } from './core/state';
import { save } from './core/save';
import { createRendererAndCamera, isLowFx } from './three/renderer';
import { createPostStack } from './three/postprocessing';
import { garageScene, refreshShowcase, rotateShowcase, animateGarage, frameShowcase } from './three/garageScene';
import { arenaScene } from './three/arenaScene';
import { updateParticles, spawnDust } from './three/particles';
import { updateCrowd } from './three/crowd';
import { applyDrive, syncCarMesh, frontVector, resetCarUpright } from './physics/vehicles';
import { updateDamageFx, updateDebrisInteractions, getRewardState } from './physics/damage';
import { flushCollisionCapture, getCaptureRecords } from './physics/collisionCapture';
import { updateAI } from './game/ai';
import { bindInput, readPlayerInput, resetInput, keys, setInputOverride } from './game/input';
import type { PlayerInput, SteelMoneySnapshot } from './game/input';
import { clamp, reseedRandom } from './core/utils';
import { yawForDir } from './physics/world';
import type { PanelDamage } from './core/types';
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
  onStartDerby: () => startDerby(),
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
function reseed(n: number) {
  if (Number.isFinite(n)) reseedRandom(Math.trunc(n));
}
function resetEpisode(seed?: number) {
  if (seed !== undefined && seed !== null && Number.isFinite(seed)) reseedRandom(Math.trunc(seed));
  setInputOverride(null);
  exitToGarage();
  startDerby();
}
if (S.debug) window.__steelMoney = { S, startDerby, exitToGarage, crashRecords: getCaptureRecords, audioState: getAudioDebugState, snapshot, setInput, teleportPlayer, setTimeScale, reseed, resetEpisode };

const clock = new THREE.Clock();
const _wv = new THREE.Vector3(), _fwd = new THREE.Vector3();
let hudAcc = 0, miniAcc = 0, elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const rawDt = Math.min(clock.getDelta(), 0.05);
  const dt = rawDt * timeScale; // ?debug time scale: countdown/racing only (garage uses rawDt)
  elapsed += rawDt;

  if (S.mode === 'garage') {
    rig.controls.update();
    rotateShowcase(rawDt);
    animateGarage(rawDt, elapsed);
    if (lastScene !== garageScene) { lastScene = garageScene; post.setScene(garageScene); }
    post.render(garageScene, camera);
    return;
  }

  if (S.world && (S.mode === 'countdown' || S.mode === 'racing' || S.mode === 'finished')) {
    if (S.mode === 'countdown') updateCountdown(dt);
    if (S.mode === 'racing') { S.raceTime += dt; S.raceTimer -= dt; }

    let boosting = false, throttleLvl = 0, engLoad = 0;
    const player = S.playerCar;
    if (player) {
      if (S.mode === 'countdown') {
        playerBoosting = false;
        applyDrive(player, 0, 0, true, false, false);
        throttleLvl = keys.up ? 0.8 : 0.18;
        engLoad = keys.up ? 0.85 : 0.15; // revving against the brake strains the engine
      } else if (S.mode === 'racing') {
        const inp = readPlayerInput(dt, player);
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
    for (let i = 0; i < cars.length; i++) if (cars[i] !== player) updateAI(cars[i], dt);

    S.world.step(1 / 60, S.mode === 'finished' ? dt * 0.32 : dt, Math.max(3, Math.ceil(3 * timeScale)));
    flushCollisionCapture();

    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      syncCarMesh(c);
      const vx = c.body.velocity.x, vz = c.body.velocity.z;
      const hv = Math.sqrt(vx * vx + vz * vz);
      c.speedMph = hv * 2.237;
      updateDamageFx(c, dt, elapsed);
      if (hv > 3 && c.vehicle.numWheelsOnGround > 0) {
        c.dustAcc += dt * hv;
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
    updateParticles(dt);
    updateCrowd(elapsed);
    checkEndConditions();

    rig.update(dt, player, boosting);
    tickDamageFlash(dt);
    if (player) {
      const lvl = Math.min(1, Math.abs(player.fwdSpeed) / 30) * 0.75 + throttleLvl * 0.45;
      updateEngineSound(player.alive ? lvl : 0, player.alive ? throttleLvl : 0, engLoad);
      const skidLvl = player.vehicle.sliding ? Math.min(1, (player.speedMph || 0) / 25) : 0;
      updateSkid(skidLvl);
    }
    hudAcc += dt;
    if (hudAcc > 0.09) { hudAcc = 0; updateHUD(); }
    miniAcc += dt;
    if (miniAcc > 0.13) { miniAcc = 0; drawMinimap(); }
  }
  if (lastScene !== arenaScene) { lastScene = arenaScene; post.setScene(arenaScene); }
  post.render(arenaScene, camera);
}
window.__gameBooted = true;
document.getElementById('loadFail')?.classList.add('hidden');
animate();
