import * as THREE from 'three';
import { S } from './core/state.js';
import { save } from './core/save.js';
import { createRendererAndCamera, isLowFx } from './three/renderer.js';
import { createPostStack } from './three/postprocessing.js';
import { garageScene, refreshShowcase, rotateShowcase, animateGarage, frameShowcase } from './three/garageScene.js';
import { arenaScene } from './three/arenaScene.js';
import { updateParticles, spawnDust } from './three/particles.js';
import { updateCrowd } from './three/crowd.js';
import { applyDrive, syncCarMesh, frontVector, resetCarUpright } from './physics/vehicles.js';
import { updateDamageFx, updateDebrisInteractions } from './physics/damage.js';
import { flushCollisionCapture, getCaptureRecords } from './physics/collisionCapture.js';
import { updateAI } from './game/ai.js';
import { bindInput, readPlayerInput, resetInput, keys } from './game/input.js';
import { createCameraRig } from './game/cameraRig.js';
import { initRace, startDerby, exitToGarage, updateCountdown, checkEndConditions } from './game/race.js';
import { populateOptions, refreshSelections, buildStatBars, updateStatsPanel, wireGarageUI, bindBuilderTabs, bindRandomBuild, bindPanelToggle } from './ui/builder.js';
import { updateHUD, drawMinimap, tickDamageFlash, toast } from './ui/hud.js';
import { ensureAudio, setSound, playHorn, updateEngineSound, updateSkid, getAudioDebugState } from './audio/audioEngine.js';
// Entry point: creates the renderer/camera, wires UI/input/race hooks, and runs the frame loop.

const { renderer, camera } = createRendererAndCamera();
const rig = createCameraRig(camera, renderer.domElement);
const post = createPostStack(renderer, { enabled: !isLowFx() });
let lastScene = null;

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
if (S.debug) window.__steelMoney = { S, startDerby, exitToGarage, crashRecords: getCaptureRecords, audioState: getAudioDebugState };

const clock = new THREE.Clock();
const _wv = new THREE.Vector3(), _fwd = new THREE.Vector3();
let hudAcc = 0, miniAcc = 0, elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  if (S.mode === 'garage') {
    rig.controls.update();
    rotateShowcase(dt);
    animateGarage(dt, elapsed);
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
        applyDrive(player, 0, 0, true, false, false);
        throttleLvl = keys.up ? 0.8 : 0.18;
        engLoad = keys.up ? 0.85 : 0.15; // revving against the brake strains the engine
      } else if (S.mode === 'racing') {
        const inp = readPlayerInput(dt, player);
        boosting = inp.boosting;
        throttleLvl = Math.abs(inp.throttle) > 0 ? 1 : 0.3;
        engLoad = inp.boosting ? 1 : (inp.throttle > 0 ? 0.7 : 0);
        applyDrive(player, inp.throttle, inp.steer, inp.brake, inp.handbrake, inp.boosting);
      } else {
        applyDrive(player, 0, 0, true, false, false);
      }
    }
    const cars = S.cars;
    for (let i = 0; i < cars.length; i++) if (cars[i] !== player) updateAI(cars[i], dt);

    S.world.step(1 / 60, S.mode === 'finished' ? dt * 0.32 : dt, 3);
    flushCollisionCapture(); // ?debug-only: log measured-vs-predicted Δv (collisionCapture)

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
