import type { PlayerInput } from '../../game/input';

// Canonical action shared by every driver path (spec section 2).
// Positive steer is left (game convention); throttle positive is forward.
export interface CanonicalAction {
  steer: number;
  throttle: number;
  boost?: number;
  handbrake?: number;
}

// RGB24 frame, top row first (spec section 3).
export interface CapturedFrame {
  data: Uint8Array;
  width: number;
  height: number;
  channels: 3;
}

export interface CarObs {
  carId: number;
  frame: CapturedFrame | null;
  vector: number[];
  specVersion: 2;
}

// Frame camera view: 'chase' is the low ego camera; 'top' is the overhead
// ego-follow camera (forward-up, sees all around the car). Both are placed
// from the seat car's pose. Training and live inference must use the same view.
export type CaptureView = 'chase' | 'top';

export interface Driver {
  readonly name: string;
  readonly needsFrame?: boolean;
  readonly view?: CaptureView; // default 'chase'
  reset(seed?: number): void;
  decide(obs: CarObs): CanonicalAction | null | Promise<CanonicalAction | null>;
}

// Shared clamp for every driver path (script, ONNX, training mapping).
export function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

// Pure mapping from a canonical action to the game's PlayerInput.
// A negative throttle at forward speed is the mechanical brake.
export function canonicalToPlayerInput(action: CanonicalAction, fwdSpeed: number): PlayerInput {
  const steer = clampNum(finiteOr(action.steer, 0), -1, 1);
  const throttle = clampNum(finiteOr(action.throttle, 0), -1, 1);
  const boosting = finiteOr(action.boost, 0) > 0.5;
  const handbrake = finiteOr(action.handbrake, 0) > 0.5;
  if (throttle < -0.05 && fwdSpeed > 0.8) {
    return { throttle: 0, steer, brake: true, handbrake, boosting };
  }
  return { throttle, steer, brake: false, handbrake, boosting };
}

// Accepts the object form or the array form [steer, throttle, boost?].
export function normalizeAction(input: CanonicalAction | readonly number[]): CanonicalAction {
  if (Array.isArray(input)) {
    return {
      steer: finiteOr(input[0], 0),
      throttle: finiteOr(input[1], 0),
      boost: finiteOr(input[2], 0),
    };
  }
  const obj = input as unknown as CanonicalAction;
  return {
    steer: finiteOr(obj.steer, 0),
    throttle: finiteOr(obj.throttle, 0),
    boost: finiteOr(obj.boost, 0),
    handbrake: finiteOr(obj.handbrake, 0),
  };
}
