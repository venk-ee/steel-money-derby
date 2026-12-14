import { DEFAULT_FRAME_H, DEFAULT_FRAME_W } from '../obsCapture';

export interface AgentManifest {
  specVersion: number;
  inputs: { image?: string; vector?: string };
  image: { width: number; height: number; mean: [number, number, number]; std: [number, number, number] };
  outputs: { action: string };
  action: { type: string; layout: string[]; boostThreshold: number; handbrakeThreshold?: number };
}

export const DEFAULT_MANIFEST: AgentManifest = {
  specVersion: 2,
  inputs: { image: 'image', vector: 'vector' },
  image: { width: DEFAULT_FRAME_W, height: DEFAULT_FRAME_H, mean: [0, 0, 0], std: [255, 255, 255] },
  outputs: { action: 'action' },
  action: { type: 'continuous', layout: ['steer', 'throttle', 'boost'], boostThreshold: 0.5 },
};

export function cloneDefaultManifest(): AgentManifest {
  return {
    specVersion: DEFAULT_MANIFEST.specVersion,
    inputs: { ...DEFAULT_MANIFEST.inputs },
    image: {
      width: DEFAULT_MANIFEST.image.width,
      height: DEFAULT_MANIFEST.image.height,
      mean: [...DEFAULT_MANIFEST.image.mean] as [number, number, number],
      std: [...DEFAULT_MANIFEST.image.std] as [number, number, number],
    },
    outputs: { ...DEFAULT_MANIFEST.outputs },
    action: { ...DEFAULT_MANIFEST.action, layout: [...DEFAULT_MANIFEST.action.layout] },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function optString(v: unknown, field: string): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'string') throw new Error(`manifest field "${field}" must be a string`);
  return v;
}

function optNumber(v: unknown, field: string): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`manifest field "${field}" must be a finite number`);
  return v;
}

function optVec3(v: unknown, field: string): [number, number, number] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number' || !Number.isFinite(x))) {
    throw new Error(`manifest field "${field}" must be an array of 3 finite numbers`);
  }
  return [v[0] as number, v[1] as number, v[2] as number];
}

// Missing optional fields fall back to DEFAULT_MANIFEST. Wrong types throw.
// A specVersion mismatch is not thrown here; the caller decides (panel refuses to run).
export function parseManifest(input: unknown): AgentManifest {
  const m = cloneDefaultManifest();
  if (input === undefined || input === null) return m;
  if (!isRecord(input)) throw new Error('manifest must be a JSON object');

  const specVersion = optNumber(input.specVersion, 'specVersion');
  if (specVersion !== undefined) m.specVersion = specVersion;

  if (input.inputs !== undefined) {
    if (!isRecord(input.inputs)) throw new Error('manifest field "inputs" must be an object');
    const image = optString(input.inputs.image, 'inputs.image');
    const vector = optString(input.inputs.vector, 'inputs.vector');
    m.inputs = {};
    if (image !== undefined) m.inputs.image = image;
    if (vector !== undefined) m.inputs.vector = vector;
  }

  if (input.image !== undefined) {
    if (!isRecord(input.image)) throw new Error('manifest field "image" must be an object');
    const width = optNumber(input.image.width, 'image.width');
    const height = optNumber(input.image.height, 'image.height');
    // Must match the capture clamp (obsCapture clampSize: 32..320): the ONNX
    // driver sizes its tensor from these values but the frame arrives at the
    // clamped size, so anything outside that range would scramble strides.
    if (width !== undefined) {
      if (!Number.isInteger(width) || width < 32 || width > 320) throw new Error('manifest field "image.width" must be an integer between 32 and 320');
      m.image.width = width;
    }
    if (height !== undefined) {
      if (!Number.isInteger(height) || height < 32 || height > 320) throw new Error('manifest field "image.height" must be an integer between 32 and 320');
      m.image.height = height;
    }
    const mean = optVec3(input.image.mean, 'image.mean');
    const std = optVec3(input.image.std, 'image.std');
    if (mean) m.image.mean = mean;
    if (std) m.image.std = std;
  }

  if (input.outputs !== undefined) {
    if (!isRecord(input.outputs)) throw new Error('manifest field "outputs" must be an object');
    const action = optString(input.outputs.action, 'outputs.action');
    if (action !== undefined) m.outputs.action = action;
  }

  if (input.action !== undefined) {
    if (!isRecord(input.action)) throw new Error('manifest field "action" must be an object');
    const type = optString(input.action.type, 'action.type');
    if (type !== undefined) m.action.type = type;
    if (input.action.layout !== undefined) {
      if (!Array.isArray(input.action.layout) || input.action.layout.some((x) => typeof x !== 'string')) {
        throw new Error('manifest field "action.layout" must be an array of strings');
      }
      m.action.layout = [...input.action.layout];
    }
    const boostThreshold = optNumber(input.action.boostThreshold, 'action.boostThreshold');
    if (boostThreshold !== undefined) m.action.boostThreshold = boostThreshold;
    const handbrakeThreshold = optNumber(input.action.handbrakeThreshold, 'action.handbrakeThreshold');
    if (handbrakeThreshold !== undefined) m.action.handbrakeThreshold = handbrakeThreshold;
  }

  return m;
}
