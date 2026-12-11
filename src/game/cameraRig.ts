import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clamp, lerp } from '../core/utils';
import { S } from '../core/state';
import { ARENA } from '../core/parts';
import type { Car } from '../core/types';

// Camera behaviour: garage orbit, chase cam, hood cam, shake, and FOV kick.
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

  let mode = 0; // 0 chase, 1 hood
  let camInit = false;
  const camFwd = new THREE.Vector3(0, 0, -1);
  const _target = new THREE.Vector3();
  const _look = new THREE.Vector3();
  const _fwd = new THREE.Vector3();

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
  }

  function toggleMode() {
    mode = (mode + 1) % 2;
    camInit = false;
    return mode ? 'Hood cam' : 'Chase cam';
  }

  function update(dt: number, player: Car | null, boosting: boolean) {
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
      camera.position.x += (Math.random() * 2 - 1) * S.shake * 0.14;
      camera.position.y += (Math.random() * 2 - 1) * S.shake * 0.1;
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
