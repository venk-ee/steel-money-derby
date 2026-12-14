import { clampNum } from '../api/driverApi';
import type { CanonicalAction, CaptureView, CarObs, Driver } from '../api/driverApi';
import { cloneDefaultManifest } from '../api/manifest';
import type { AgentManifest } from '../api/manifest';
import { VECTOR_DIM } from '../vectorSpec';
import type { InferenceSession, Tensor } from 'onnxruntime-web';

type OrtModule = typeof import('onnxruntime-web');

// ONNX driver (spec sections 6-7). The runtime is dynamic-imported here and
// nowhere else. Its WASM binaries are self-hosted: the Vite plugin in
// vite.config.ts copies them from the pinned onnxruntime-web package into
// dist/ort/ at build time (and serves them in dev), so no CDN is involved
// and the shipped version always matches package.json. One thread: no
// cross-origin isolation needed.
export class OnnxDriver implements Driver {
  readonly name = 'onnx';
  // Vector-only manifests skip the (expensive) frame capture entirely.
  get needsFrame(): boolean {
    return this.manifest.inputs.image !== undefined;
  }
  // Live inference must see the same view training uses (spec section 3):
  // the overhead 'top' capture, not the capture default ('chase').
  readonly view: CaptureView = 'top';
  lastInferenceMs = 0;

  private session: InferenceSession | null = null;
  private ort: OrtModule | null = null;
  private manifest: AgentManifest = cloneDefaultManifest();

  isLoaded(): boolean {
    return this.session !== null;
  }

  async load(model: ArrayBuffer, manifest: AgentManifest): Promise<void> {
    if (manifest.action.type && manifest.action.type !== 'continuous') {
      throw new Error(`Unsupported manifest action.type "${manifest.action.type}"; only "continuous" is implemented.`);
    }
    const ort = await import('onnxruntime-web');
    // Absolute URL: ORT dynamic-imports the .mjs glue by specifier, so a
    // bare relative prefix fails to resolve.
    ort.env.wasm.wasmPaths = new URL('ort/', document.baseURI).href;
    ort.env.wasm.numThreads = 1;
    if (this.session) {
      await this.session.release();
      this.session = null;
    }
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    this.ort = ort;
    this.session = session;
    this.manifest = manifest;
    this.lastInferenceMs = 0;
  }

  async unload(): Promise<void> {
    if (this.session) {
      await this.session.release();
      this.session = null;
    }
    this.ort = null;
    this.manifest = cloneDefaultManifest();
    this.lastInferenceMs = 0;
  }

  reset(_seed?: number): void {
    this.lastInferenceMs = 0;
  }

  async decide(obs: CarObs): Promise<CanonicalAction | null> {
    if (!this.session || !this.ort) return null;
    const m = this.manifest;
    const feeds: Record<string, Tensor> = {};

    const imageName = m.inputs.image;
    if (imageName) {
      if (!obs.frame) return null;
      const w = m.image.width;
      const h = m.image.height;
      if (!Number.isInteger(w) || !Number.isInteger(h) || w < 32 || w > 320 || h < 32 || h > 320) {
        throw new Error(`Manifest image size ${w}x${h} is outside the supported 32..320 range.`);
      }
      if (obs.frame.width !== w || obs.frame.height !== h) {
        throw new Error(`Captured frame ${obs.frame.width}x${obs.frame.height} does not match manifest image ${w}x${h}.`);
      }
      const pixels = w * h;
      const data = new Float32Array(3 * pixels);
      const src = obs.frame.data;
      const count = Math.min(pixels, Math.floor(src.length / 3));
      for (let i = 0; i < count; i++) {
        for (let c = 0; c < 3; c++) {
          const mean = m.image.mean[c] ?? 0;
          const stdRaw = m.image.std[c] ?? 255;
          const std = stdRaw === 0 ? 1 : stdRaw;
          data[c * pixels + i] = ((src[i * 3 + c] as number) - mean) / std;
        }
      }
      feeds[imageName] = new this.ort.Tensor('float32', data, [1, 3, h, w]);
    }

    const vectorName = m.inputs.vector;
    if (vectorName) {
      // Prefer the observation's own length (buildVector always returns
      // VECTOR_DIM); fall back to VECTOR_DIM for a degenerate empty vector.
      const vecLen = obs.vector.length > 0 ? obs.vector.length : VECTOR_DIM;
      const vec = new Float32Array(vecLen);
      for (let i = 0; i < vecLen; i++) {
        const v = obs.vector[i];
        vec[i] = v !== undefined && Number.isFinite(v) ? v : 0;
      }
      feeds[vectorName] = new this.ort.Tensor('float32', vec, [1, vecLen]);
    }

    const t0 = performance.now();
    const results = await this.session.run(feeds);
    this.lastInferenceMs = performance.now() - t0;

    let out: Tensor | undefined = results[m.outputs.action];
    if (!out) out = Object.values(results)[0];
    if (!out) return null;
    const raw: unknown = out.data;
    const arr = raw as ArrayLike<number>;
    const at = (i: number): number => {
      const v = arr[i];
      return v !== undefined && Number.isFinite(v) ? v : 0;
    };

    // Recognized layout names fill their fields (missing fields stay 0, so a
    // layout without 'boost' can never boost); only a layout with no
    // recognized names at all falls back to positional steer/throttle/boost.
    let steer = 0;
    let throttle = 0;
    let boost = 0;
    let handbrake = 0;
    let recognized = false;
    m.action.layout.forEach((field, i) => {
      if (field === 'steer') { steer = at(i); recognized = true; }
      else if (field === 'throttle') { throttle = at(i); recognized = true; }
      else if (field === 'boost') { boost = at(i); recognized = true; }
      else if (field === 'handbrake') { handbrake = at(i); recognized = true; }
    });
    if (!recognized && m.action.layout.length > 0) {
      steer = at(0); throttle = at(1); boost = at(2);
    }

    const boostThreshold = m.action.boostThreshold;
    const handbrakeThreshold = m.action.handbrakeThreshold ?? 0.5;
    return {
      steer: clampNum(steer, -1, 1),
      throttle: clampNum(throttle, -1, 1),
      boost: boost > boostThreshold ? 1 : 0,
      handbrake: handbrake > handbrakeThreshold ? 1 : 0,
    };
  }
}
