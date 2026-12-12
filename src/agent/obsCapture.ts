import * as THREE from 'three';
import { arenaScene } from '../three/arenaScene';
import { ARENA } from '../core/parts';
import type { CapturedFrame } from './api/driverApi';
import type { CarPose } from './gameAdapter';

export interface PoseSource {
  getCarPose(carId: number): CarPose | null;
  mode(): string;
  withFeelZeroed(fn: () => void): void;
}

export interface ObsCapture {
  capture(carId: number, width?: number, height?: number): CapturedFrame | null;
}

function clampSize(v: number | undefined, fallback: number): number {
  if (v === undefined || !Number.isFinite(v)) return fallback;
  return Math.max(32, Math.min(320, Math.round(v)));
}

// Stateless chase camera: renders the arena scene straight to a render
// target from the car's body pose (spec section 3). Sizes clamp to 32..320.
export function createObsCapture(deps: { renderer: THREE.WebGLRenderer; adapter: PoseSource }): ObsCapture {
  const { renderer, adapter } = deps;
  const camera = new THREE.PerspectiveCamera(62, 128 / 96, 0.3, 600);
  // Created eagerly so first-capture object creation cannot draw from a
  // freshly seeded episode stream mid-episode.
  const rt = new THREE.WebGLRenderTarget(128, 96);
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  // One throwaway render now: shadow targets and shader programs are created
  // lazily on first render, and their creation draws from Math.random, which
  // would otherwise shift a freshly seeded episode's stream (episode 1 only).
  renderer.setRenderTarget(rt);
  adapter.withFeelZeroed(() => renderer.render(arenaScene, camera));
  renderer.setRenderTarget(null);

  return {
    capture(carId: number, width = 128, height = 96): CapturedFrame | null {
      if (adapter.mode() === 'garage') return null;
      const pose = adapter.getCarPose(carId);
      if (!pose) return null;

      const w = clampSize(width, 128);
      const h = clampSize(height, 96);

      const [px, py, pz] = pose.pos;
      const [qx, qy, qz, qw] = pose.quat;
      let fx = -2 * (qx * qz + qw * qy);
      let fz = 2 * (qx * qx + qy * qy) - 1;
      const fl = Math.hypot(fx, fz);
      if (fl < 1e-6 || !Number.isFinite(fl)) { fx = 0; fz = -1; } else { fx /= fl; fz /= fl; }

      const camX = Math.max(-(ARENA.hw - 1), Math.min(ARENA.hw - 1, px - fx * 9.5));
      const camZ = Math.max(-(ARENA.hd - 1), Math.min(ARENA.hd - 1, pz - fz * 9.5));
      camera.position.set(camX, py + 3.4, camZ);
      camera.lookAt(px + fx * 6, py + 1.25, pz + fz * 6);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();

      if (rt.width !== w || rt.height !== h) {
        rt.setSize(w, h);
        rt.texture.colorSpace = THREE.SRGBColorSpace;
      }

      renderer.setRenderTarget(rt);
      adapter.withFeelZeroed(() => renderer.render(arenaScene, camera));
      const rgba = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, rgba);
      renderer.setRenderTarget(null);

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

export function frameToBase64(frame: CapturedFrame): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < frame.data.length; i += chunk) {
    out += String.fromCharCode(...frame.data.subarray(i, i + chunk));
  }
  return btoa(out);
}
