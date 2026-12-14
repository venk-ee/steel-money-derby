import * as THREE from 'three';
import { arenaScene } from '../three/arenaScene';
import { ARENA } from '../core/parts';
import type { CapturedFrame, CaptureView } from './api/driverApi';
import type { CarPose } from './gameAdapter';

export interface PoseSource {
  getCarPose(carId: number): CarPose | null;
  mode(): string;
  withFeelZeroed(fn: () => void): void;
}

export interface ObsCapture {
  capture(carId: number, width?: number, height?: number, view?: CaptureView): CapturedFrame | null;
}

// Default capture size (spec section 3); single source for every consumer
// (manifest defaults, agent player frame size, capture defaults below).
export const DEFAULT_FRAME_W = 128;
export const DEFAULT_FRAME_H = 96;

function clampSize(v: number | undefined, fallback: number): number {
  if (v === undefined || !Number.isFinite(v)) return fallback;
  return Math.max(32, Math.min(320, Math.round(v)));
}

// Stateless cameras from the car's body pose (spec section 3): 'chase' is
// low behind the car; 'top' is a high overhead follow camera (forward-up,
// ~29x38 m footprint around the car at 128x96, so cars/piles stay readable
// and the view still covers behind the car). Sizes clamp to 32..320.
export function createObsCapture(deps: { renderer: THREE.WebGLRenderer; adapter: PoseSource }): ObsCapture {
  const { renderer, adapter } = deps;
  const camera = new THREE.PerspectiveCamera(62, DEFAULT_FRAME_W / DEFAULT_FRAME_H, 0.3, 600);
  // Created eagerly so first-capture object creation cannot draw from a
  // freshly seeded episode stream mid-episode.
  const rt = new THREE.WebGLRenderTarget(DEFAULT_FRAME_W, DEFAULT_FRAME_H);
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  // Reused readback scratch (the returned RGB data stays freshly allocated
  // per capture so callers can hold onto frames).
  let scratchRgba = new Uint8Array(DEFAULT_FRAME_W * DEFAULT_FRAME_H * 4);
  // Shadow map is refreshed on the first capture and then by the regular
  // human render (shadowMap.autoUpdate restored around captures), instead
  // of a 2048x2048 shadow pass inside every single capture.
  let shadowPrimed = false;
  // One throwaway render now: shadow targets and shader programs are created
  // lazily on first render, and their creation draws from Math.random, which
  // would otherwise shift a freshly seeded episode's stream (episode 1 only).
  renderer.setRenderTarget(rt);
  adapter.withFeelZeroed(() => renderer.render(arenaScene, camera));
  renderer.setRenderTarget(null);

  return {
    capture(carId: number, width = DEFAULT_FRAME_W, height = DEFAULT_FRAME_H, view: CaptureView = 'chase'): CapturedFrame | null {
      if (adapter.mode() === 'garage') return null;

      const w = clampSize(width, DEFAULT_FRAME_W);
      const h = clampSize(height, DEFAULT_FRAME_H);

      const pose = adapter.getCarPose(carId);
      if (!pose) return null;

      const [px, py, pz] = pose.pos;
      const [qx, qy, qz, qw] = pose.quat;
      let fx = -2 * (qx * qz + qw * qy);
      let fz = 2 * (qx * qx + qy * qy) - 1;
      const fl = Math.hypot(fx, fz);
      if (fl < 1e-6 || !Number.isFinite(fl)) { fx = 0; fz = -1; } else { fx /= fl; fz /= fl; }

      if (view === 'top') {
        // Ego overhead follow: 24 m above and 7 m behind the car, looking 4 m
        // ahead — forward is up-screen, footprint ~29x38 m at 128x96, so cars,
        // piles and stacks stay readable and the view covers behind the car.
        const camX = Math.max(-(ARENA.hw - 1), Math.min(ARENA.hw - 1, px - fx * 7));
        const camZ = Math.max(-(ARENA.hd - 1), Math.min(ARENA.hd - 1, pz - fz * 7));
        camera.position.set(camX, py + 24, camZ);
        camera.lookAt(px + fx * 4, py, pz + fz * 4);
      } else {
        const camX = Math.max(-(ARENA.hw - 1), Math.min(ARENA.hw - 1, px - fx * 9.5));
        const camZ = Math.max(-(ARENA.hd - 1), Math.min(ARENA.hd - 1, pz - fz * 9.5));
        camera.position.set(camX, py + 3.4, camZ);
        camera.lookAt(px + fx * 6, py + 1.25, pz + fz * 6);
      }
      camera.fov = 62;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();

      if (rt.width !== w || rt.height !== h) {
        rt.setSize(w, h);
        rt.texture.colorSpace = THREE.SRGBColorSpace;
      }

      renderer.setRenderTarget(rt);
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      if (!shadowPrimed) renderer.shadowMap.needsUpdate = true;
      try {
        adapter.withFeelZeroed(() => renderer.render(arenaScene, camera));
      } finally {
        renderer.shadowMap.autoUpdate = prevShadowAuto;
        shadowPrimed = true;
      }
      if (scratchRgba.length !== w * h * 4) scratchRgba = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, scratchRgba);
      renderer.setRenderTarget(null);
      const rgba = scratchRgba;

      // readRenderTargetPixels is bottom-row first; flip and strip alpha.
      const data = new Uint8Array(w * h * 3);
      for (let y = 0; y < h; y++) {
        const srcRow = (h - 1 - y) * w * 4;
        const dstRow = y * w * 3;
        for (let x = 0; x < w; x++) {
          const s = srcRow + x * 4;
          const d = dstRow + x * 3;
          data[d] = rgba[s] as number;
          data[d + 1] = rgba[s + 1] as number;
          data[d + 2] = rgba[s + 2] as number;
        }
      }
      return { data, width: w, height: h, channels: 3 };
    },
  };
}

