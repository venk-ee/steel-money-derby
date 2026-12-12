import type { CanonicalAction, CarObs, Driver } from '../api/driverApi';
import { cloneDefaultManifest } from '../api/manifest';
import type { AgentManifest } from '../api/manifest';
import type { InferenceSession, Tensor } from 'onnxruntime-web';

type OrtModule = typeof import('onnxruntime-web');

const ORT_VERSION = '1.31.1';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// ONNX driver (spec sections 6-7). The runtime is dynamic-imported here and
// nowhere else, with its WASM binaries served from the matching-version
// jsDelivr directory. One thread: no cross-origin isolation needed.
export class OnnxDriver implements Driver {
  readonly name = 'onnx';
  readonly needsFrame = true;
  lastInferenceMs = 0;

  private session: InferenceSession | null = null;
  private ort: OrtModule | null = null;
  private manifest: AgentManifest = cloneDefaultManifest();

  isLoaded(): boolean {
    return this.session !== null;
  }

  async load(model: ArrayBuffer, manifest: AgentManifest): Promise<void> {
    const ort = await import('onnxruntime-web');
    ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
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
      const vec = new Float32Array(46);
      for (let i = 0; i < Math.min(46, obs.vector.length); i++) {
        const v = obs.vector[i];
        vec[i] = v !== undefined && Number.isFinite(v) ? v : 0;
      }
      feeds[vectorName] = new this.ort.Tensor('float32', vec, [1, 46]);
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

    // Defaults by index, then recognized layout names override them.
    let steer = at(0);
    let throttle = at(1);
    let boost = at(2);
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
      steer: clamp(steer, -1, 1),
      throttle: clamp(throttle, -1, 1),
      boost: boost > boostThreshold ? 1 : 0,
      handbrake: handbrake > handbrakeThreshold ? 1 : 0,
    };
  }
}
