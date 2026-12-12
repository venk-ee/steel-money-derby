import type { CanonicalAction, CarObs, Driver } from '../api/driverApi';
import { VECTOR_INDEX } from '../vectorSpec';
import type { VectorFieldName } from '../vectorSpec';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// Heuristic driver (spec section 6): steer at the nearest opponent slot,
// or at the arena centre when no opponent slot is present. Positive game
// steer is left, so a target to the ego's right needs negative steer.
// The only state is a stuck counter, cleared by reset().
export class ScriptDriver implements Driver {
  readonly name = 'script';
  readonly needsFrame = false;
  private stuck = 0;
  private reversePulse = 0;

  reset(_seed?: number): void {
    this.stuck = 0;
    this.reversePulse = 0;
  }

  decide(obs: CarObs): CanonicalAction | null {
    const field = (name: VectorFieldName): number => {
      const v = obs.vector[VECTOR_INDEX[name]];
      return v !== undefined && Number.isFinite(v) ? v : 0;
    };

    if (field('alive') === 0) return null;

    const fwdSpeed = field('egoFwdSpeed') * 30;
    let right: number;
    let fwd: number;
    if (field('opp0Present') > 0.5) {
      right = field('opp0Right');
      fwd = field('opp0Fwd');
    } else {
      right = field('centerRight');
      fwd = field('centerFwd');
    }

    const steer = clamp(-Math.atan2(right, fwd) * 1.4, -1, 1);

    let throttle = 1;
    if (this.reversePulse > 0) {
      throttle = -1;
      this.reversePulse -= 1;
      if (this.reversePulse <= 0) {
        this.reversePulse = 0;
        this.stuck = 0;
      }
    } else if (Math.abs(fwdSpeed) < 0.3) {
      this.stuck += 1;
      if (this.stuck > 20) {
        this.reversePulse = 9;
        throttle = -1;
      }
    } else {
      this.stuck = 0;
    }

    const boost = field('boost') > 0.15 && fwd > 0 ? 1 : 0;
    return { steer, throttle, boost };
  }
}
