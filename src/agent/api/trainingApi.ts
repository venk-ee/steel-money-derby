import { canonicalToPlayerInput, normalizeAction } from './driverApi';
import type { CanonicalAction, CapturedFrame, CaptureView } from './driverApi';
import { OBS_SPEC_VERSION, buildVector } from '../vectorSpec';
import type { CarStateLike } from '../vectorSpec';
import type { PlayerInput, SteelMoneySnapshot } from '../../game/input';
import type { ObsCapture } from '../obsCapture';

export interface TrainResponse {
  specVersion: 2;
  frame: CapturedFrame | null;
  frameBase64: string | null;
  vector: number[];
  reward: number;
  terminated: boolean;
  truncated: boolean;
  info: {
    mode: string;
    raceTime: number;
    carsAlive: number;
    playerAlive: boolean;
    frameSkip: number;
  };
}

export interface TrainResetOpts {
  opponents?: number;
  skipCountdown?: boolean;
  capture?: { width?: number; height?: number; view?: CaptureView } | false;
}

export interface TrainStepOpts {
  frameSkip?: number;
  capture?: { width?: number; height?: number; view?: CaptureView } | false;
}

// The slice of the game adapter the training API needs.
export interface TrainingAdapter {
  resetTrainEpisode(seed?: number, opponents?: number): void;
  restoreSave(): void;
  setPlayerInput(input: PlayerInput | null): void;
  stepSim(seconds: number): SteelMoneySnapshot;
  getRewardTotal(): number;
  getCarStates(): CarStateLike[];
  playerId(): number | null;
  playerAlive(): boolean;
  mode(): string;
  raceInfo(): { raceTime: number; raceTimer: number };
}

export interface TrainingDeps {
  adapter: TrainingAdapter;
  capture: ObsCapture;
}

const STEP = 1 / 60;

// base64 of frame.data for JSON/CDP transports (this API's only caller).
function frameToBase64(frame: CapturedFrame): string {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < frame.data.length; i += chunk) {
    out += String.fromCharCode(...frame.data.subarray(i, i + chunk));
  }
  return btoa(out);
}
type CaptureOpt = { width?: number; height?: number; view?: CaptureView } | false | undefined;

export function registerTrainingApi(target: Record<string, unknown>, deps: TrainingDeps): void {
  const { adapter, capture } = deps;

  function buildResponse(frameSkip: number, captureOpt: CaptureOpt, reward: number, terminated: boolean): TrainResponse {
    const states = adapter.getCarStates();
    const pid = adapter.playerId();
    const clock = adapter.raceInfo();
    const carsAlive = states.filter((c) => c.alive).length;
    const vector = buildVector(states, pid ?? -1, { raceTime: clock.raceTime, raceTimer: clock.raceTimer, carsAlive });

    let frame: CapturedFrame | null = null;
    if (captureOpt !== false && pid !== null) {
      // Training default is the overhead top view (the same view live
      // inference uses); pass view:'chase' for the low chase camera instead.
      frame = capture.capture(pid, captureOpt?.width, captureOpt?.height, captureOpt?.view ?? 'top');
    }

    return {
      specVersion: OBS_SPEC_VERSION,
      frame,
      frameBase64: frame ? frameToBase64(frame) : null,
      vector,
      reward,
      terminated,
      truncated: false,
      info: {
        mode: adapter.mode(),
        raceTime: clock.raceTime,
        carsAlive,
        playerAlive: adapter.playerAlive(),
        frameSkip,
      },
    };
  }

  function trainReset(seed?: number, opts?: TrainResetOpts): TrainResponse {
    adapter.resetTrainEpisode(seed, opts?.opponents);
    if (opts?.skipCountdown !== false) {
      let steps = 0;
      while (adapter.mode() === 'countdown' && steps < 360) {
        adapter.stepSim(STEP);
        steps += 1;
      }
    }
    return buildResponse(0, opts?.capture, 0, false);
  }

  function trainStep(
    action: CanonicalAction | readonly number[],
    opts?: TrainStepOpts,
  ): TrainResponse {
    const rawSkip = opts?.frameSkip ?? 4;
    const frameSkip = Number.isFinite(rawSkip) ? Math.max(1, Math.min(1200, Math.trunc(rawSkip))) : 4;

    const statesBefore = adapter.getCarStates();
    const pid = adapter.playerId();
    const ego = pid !== null ? statesBefore.find((c) => c.id === pid) : undefined;
    const fwdSpeed = ego ? ego.fwdSpeed : 0;

    const rewardBefore = adapter.getRewardTotal();
    adapter.setPlayerInput(canonicalToPlayerInput(normalizeAction(action), fwdSpeed));
    for (let i = 0; i < frameSkip; i++) adapter.stepSim(STEP);

    const reward = adapter.getRewardTotal() - rewardBefore;
    const finished = adapter.mode() === 'finished';
    const terminated = !adapter.playerAlive() || finished;
    if (finished) adapter.restoreSave();
    return buildResponse(frameSkip, opts?.capture, reward, terminated);
  }

  target.trainReset = trainReset;
  target.trainStep = trainStep;
}
