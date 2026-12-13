import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clamp, lerp } from '../core/utils';
import { S } from '../core/state';
import { ARENA } from '../core/parts';
import { arenaScene } from '../three/arenaScene';
import type { Car } from '../core/types';

export interface CameraRig {
  controls: OrbitControls;
  garageView: () => void;
  resetForRace: () => void;
  toggleMode: () => string;
  update: (dt: number, player: Car | null, boosting: boolean) => void;
}

export function createCameraRig(camera: THREE.PerspectiveCamera, domElement: HTMLElement): CameraRig {
  const controls = new OrbitControls(camera, domElement);
  controls.target.set(0, 1.1, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 4;
  controls.maxDistance = 14;
  controls.maxPolarAngle = 1.52;
  controls.enablePan = false;

  let mode = 0; // 0 chase, 1 hood, 2 arena overview
  let camInit = false;
  const camFwd = new THREE.Vector3(0, 0, -1);
  const _target = new THREE.Vector3();
  const _look = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  // Arena overview (mode 2): static elevated SE framing of the whole ring. The view
  // direction and camera axes (right/up as THREE lookAt derives them toward the origin)
  // are constant, so build them once; only the fit distance depends on live fov/aspect.
  const _arenaDir = new THREE.Vector3(
    Math.sin(THREE.MathUtils.degToRad(35)) * Math.cos(THREE.MathUtils.degToRad(48)),
    Math.sin(THREE.MathUtils.degToRad(48)),
    Math.cos(THREE.MathUtils.degToRad(35)) * Math.cos(THREE.MathUtils.degToRad(48)),
  );
  const _arenaRight = new THREE.Vector3(0, 1, 0).cross(_arenaDir).normalize();
  const _arenaUp = new THREE.Vector3().crossVectors(_arenaDir, _arenaRight);
  // Fit points: ring corners expanded 5 m past the walls (covers barrier offset and
  // the fence line at hw/hd+4.5), at ground level and fence-top height (~3.7 m -> 4),
  // plus the far banner top (~11.6 m in arenaScene, rounded to 12) on the far fence line.
  const _arenaPts: Array<[number, number, number]> = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const y of [0, 4]) _arenaPts.push([sx * (ARENA.hw + 5), y, sz * (ARENA.hd + 5)]);
    }
  }
  _arenaPts.push([0, 12, -(ARENA.hd + 5)]);
  // Velocity arrows (arena mode only): pooled ArrowHelpers parented to the persistent
  // arena scene, one per car, created lazily on the first arena-mode frame and reused
  // across races. Hidden in every other mode (see update/toggleMode).
  const _arrows: THREE.ArrowHelper[] = [];
  const _arrowDir = new THREE.Vector3();

  function hideArrows() {
    for (const a of _arrows) a.visible = false;
  }

  function updateArrows() {
    while (_arrows.length < S.cars.length) {
      const a = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 1, 0x7dd7ff, 0.4, 0.25);
      a.visible = false;
      arenaScene.add(a);
      _arrows.push(a);
    }
    for (let i = 0; i < _arrows.length; i++) {
      const arrow = _arrows[i];
      const car = S.cars[i];
      if (!car || !car.alive) {
        arrow.visible = false;
        continue;
      }
      const vx = car.body.velocity.x, vz = car.body.velocity.z;
      const speed = Math.hypot(vx, vz);
      if (speed >= 0.5) _arrowDir.set(vx / speed, 0, vz / speed);
      else {
        // (Near-)stationary: show facing with minimum length instead of a zero arrow.
        _arrowDir.set(0, 0, -1).applyQuaternion(car.group.quaternion);
        _arrowDir.y = 0;
        if (_arrowDir.lengthSq() < 1e-6) _arrowDir.set(0, 0, -1); else _arrowDir.normalize();
      }
      const len = clamp(speed * 0.35, 0.9, 7);
      // Chunky head (vs ArrowHelper defaults): at overview distance a default head is
      // only a few pixels, so the cone needs the extra girth to read at a glance.
      const headLen = clamp(len * 0.35, 0.45, 1.8);
      arrow.position.copy(car.group.position);
      arrow.position.y += 1.6;
      arrow.setDirection(_arrowDir);
      arrow.setLength(len, headLen, headLen * 0.9);
      arrow.setColor(car.isPlayer ? 0xe8641b : 0x7dd7ff);
      arrow.visible = true;
    }
  }

  function garageView() {
    camera.position.set(8.5, 4.2, 9.5);
    camera.fov = 62;
    camera.updateProjectionMatrix();
    controls.target.set(0, 1.1, 0);
    controls.enabled = true;
  }

  function resetForRace() {
    controls.enabled = false;
    mode = 0;
    camInit = false;
    hideArrows();
  }

  function toggleMode() {
    mode = (mode + 1) % 3;
    camInit = false;
    if (mode !== 2) hideArrows();
    return mode === 1 ? 'Hood cam' : mode === 2 ? 'Arena cam' : 'Chase cam';
  }

  function update(dt: number, player: Car | null, boosting: boolean) {
    if (mode !== 2) hideArrows();
    if (!player) return;
    const pos = player.group.position;
    _fwd.set(0, 0, -1).applyQuaternion(player.group.quaternion);

    if (mode === 1) {
      // Ahead of the glasshouse on every body (greenhouse base front is >= -0.92), so the
      // roof/windshield no longer fill the frame; look pitch puts the nose tip at the
      // bottom edge only, with the road ahead clear.
      player.group.localToWorld(_target.set(0, 0.98, -1.1));
      camera.position.lerp(_target, 1 - Math.exp(-dt * 30));
      player.group.localToWorld(_look.set(0, 0.05, -8));
      camera.lookAt(_look);
      camera.fov = lerp(camera.fov, 68, 1 - Math.exp(-dt * 6));
      camera.updateProjectionMatrix();
      S.shake *= Math.exp(-dt * 5.5);
      return;
    }

    if (mode === 2) {
      // Fit distance from the live frustum: for a point P (origin = lookAt centre) the
      // camera-space x/y do not depend on distance D and depth along the view axis is
      // D - dot(P, dir), so P fits with 5% headroom iff
      // D >= dot(P, dir) + max(|x|/tan(hfov/2), |y|/tan(vfov/2)) / 0.95, where
      // tan(hfov/2) = tan(vfov/2) * aspect. The max over _arenaPts frames the entire
      // ring at any aspect/fov. Returning here keeps the chase-only arena clamp and
      // car push-out below from fighting this (far outside the ring) position.
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const tanH = tanV * camera.aspect;
      let fitDist = 0;
      for (const [x, y, z] of _arenaPts) {
        const along = x * _arenaDir.x + y * _arenaDir.y + z * _arenaDir.z;
        const req = along + Math.max(
          Math.abs(x * _arenaRight.x + y * _arenaRight.y + z * _arenaRight.z) / tanH,
          Math.abs(x * _arenaUp.x + y * _arenaUp.y + z * _arenaUp.z) / tanV,
        ) / 0.95;
        if (req > fitDist) fitDist = req;
      }
      _target.copy(_arenaDir).multiplyScalar(fitDist);
      camera.position.lerp(_target, 1 - Math.exp(-dt * 4.2));
      _look.set(0, 0, 0);
      camera.lookAt(_look);
      camera.fov = lerp(camera.fov, 62, 1 - Math.exp(-dt * 5));
      camera.updateProjectionMatrix();
      // Stable overview: shake offset deliberately not applied, but still decayed
      // (as in hood cam) so stale shake does not erupt on return to chase.
      S.shake *= Math.exp(-dt * 5.5);
      updateArrows();
      return;
    }

    _fwd.y = 0;
    if (_fwd.lengthSq() < 0.001) _fwd.copy(camFwd); else _fwd.normalize();
    if (!camInit) {
      camFwd.copy(_fwd);
      _target.copy(pos).addScaledVector(_fwd, -9);
      _target.y = pos.y + 3.2;
      camera.position.copy(_target);
      camInit = true;
    }
    camFwd.lerp(_fwd, 1 - Math.exp(-dt * 3.2)).normalize();

    const spd = player.speedMph || 0;
    const dist = 8.6 + clamp(spd, 0, 90) * 0.045;
    const height = 3.1 + (player.damage > 70 ? 0.3 : 0);
    _target.copy(pos).addScaledVector(camFwd, -dist);
    _target.y = Math.max(pos.y + height, 1.3);
    // Arena clamp (below) can shrink follow distance when backing to a wall; lift the
    // target in proportion to the lost distance so the car stays framed. Computed on
    // the desired target (rebuilt each frame) so the lift can't accumulate per frame.
    {
      const actualDist = Math.hypot(
        clamp(_target.x, -ARENA.hw + 1, ARENA.hw - 1) - pos.x,
        clamp(_target.z, -ARENA.hd + 1, ARENA.hd - 1) - pos.z,
      );
      if (actualDist < 4) _target.y += (dist - actualDist) * 0.55;
    }
    camera.position.lerp(_target, 1 - Math.exp(-dt * 4.2));
    // Keep the chase cam inside the ring so backing toward a wall doesn't clip through it.
    camera.position.x = clamp(camera.position.x, -ARENA.hw + 1, ARENA.hw - 1);
    camera.position.z = clamp(camera.position.z, -ARENA.hd + 1, ARENA.hd - 1);

    if (S.shake > 0.002) {
      // Deterministic sin jitter from sim raceTime (agent determinism seam):
      // same amplitude/decay as the old Math.random jitter, but no seeded-stream
      // draws, so synchronous training steps reproduce exactly. Visual only.
      const t = S.raceTime;
      camera.position.x += Math.sin(t * 61.7 + 1.3) * S.shake * 0.14;
      camera.position.y += Math.sin(t * 83.1 + 4.2) * S.shake * 0.1;
    }
    S.shake *= Math.exp(-dt * 5.5);
    // Chase-cam push-out (chase mode only; hood cam above returns early): keep the
    // camera at least 2 m (XZ) from every car centre so a passing/ramming car can
    // never put the camera inside its mesh. Runs after shake so the radius holds.
    for (const car of S.cars) {
      const dx = camera.position.x - car.group.position.x;
      const dz = camera.position.z - car.group.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= 4) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        camera.position.x = car.group.position.x + (dx / d) * 2;
        camera.position.z = car.group.position.z + (dz / d) * 2;
      } else {
        camera.position.x = car.group.position.x - camFwd.x * 2;
        camera.position.z = car.group.position.z - camFwd.z * 2;
      }
    }

    _look.copy(pos).addScaledVector(camFwd, 5);
    _look.y = pos.y + 1.25;
    camera.lookAt(_look);

    const targetFov = 62 + clamp(spd / 90, 0, 1) * 7 + (boosting ? 5 : 0);
    camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 5));
    camera.updateProjectionMatrix();
  }

  return { controls, garageView, resetForRace, toggleMode, update };
}
