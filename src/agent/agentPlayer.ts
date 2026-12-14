import { canonicalToPlayerInput } from './api/driverApi';
import type { CanonicalAction, Driver } from './api/driverApi';
import { buildVector } from './vectorSpec';
import type { CarStateLike } from './vectorSpec';
import { DEFAULT_FRAME_H, DEFAULT_FRAME_W } from './obsCapture';
import type { ObsCapture } from './obsCapture';
import type { Car } from '../core/types';
import type { PlayerInput } from '../game/input';

export interface AgentPlayerAdapter {
  getCarStates(): CarStateLike[];
  mode(): string;
  playerId(): number | null;
  setPlayerInput(input: PlayerInput | null): void;
  raceInfo(): { raceTime: number; raceTimer: number };
}

const DRIVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'ShiftLeft', 'ShiftRight',
]);

// Seat manager (spec section 6): runs its own rAF loop, and every 4th frame
// while racing asks each seated driver for an action. Player-seat actions go
// through setPlayerInput; opponent seats are cached and handed to the game's
// external-driver hook (hookFn). A human driving key pauses the player seat.
export class AgentPlayer {
  onHumanOverride: (() => void) | null = null;
  onDriverError: ((carId: number, message: string) => void) | null = null;
  onStaleSeats: (() => void) | null = null;

  private readonly adapter: AgentPlayerAdapter;
  private readonly capture: ObsCapture;
  private seats = new Map<number, Driver>();
  private oppCache = new Map<number, CanonicalAction>();
  private paused = new Set<number>();
  private rafId = 0;
  private running = false;
  private frameCount = 0;
  private busy = false;
  private frameWidth = DEFAULT_FRAME_W;
  private frameHeight = DEFAULT_FRAME_H;

  constructor(deps: { adapter: AgentPlayerAdapter; capture: ObsCapture }) {
    this.adapter = deps.adapter;
    this.capture = deps.capture;
  }

  isRunning(): boolean {
    return this.running;
  }

  setFrameSize(width: number, height: number): void {
    this.frameWidth = width;
    this.frameHeight = height;
  }

  setSeatDriver(carId: number, driver: Driver | null): void {
    if (driver) {
      this.seats.set(carId, driver);
      driver.reset();
    } else {
      this.seats.delete(carId);
      this.oppCache.delete(carId);
    }
    if (carId === this.adapter.playerId()) {
      this.paused.delete(carId);
      this.adapter.setPlayerInput(null);
    }
  }

  resumePlayer(): void {
    const pid = this.adapter.playerId();
    if (pid !== null) this.paused.delete(pid);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    window.addEventListener('keydown', this.keyHandler);
    this.rafId = requestAnimationFrame(this.loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this.keyHandler);
    this.paused.clear();
    this.oppCache.clear();
    this.adapter.setPlayerInput(null);
  }

  // Registered with the game's external-driver hook from index.ts. Returns
  // the cached action for a driven opponent seat, converted with that car's
  // current forward speed; null hands the car back to the built-in AI.
  hookFn = (car: Car): PlayerInput | null => {
    if (!this.running) return null;
    if (!this.seats.has(car.id) || this.paused.has(car.id)) return null;
    const action = this.oppCache.get(car.id);
    if (!action) return null;
    // car.fwdSpeed is refreshed by applyDrive every step; reading it here
    // avoids rebuilding the full car-state array on every hook call.
    return canonicalToPlayerInput(action, car.fwdSpeed);
  };

  private keyHandler = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    const tag = target ? target.tagName : '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (!DRIVE_KEYS.has(e.code)) return;
    const pid = this.adapter.playerId();
    if (pid === null || !this.seats.has(pid) || this.paused.has(pid)) return;
    this.paused.add(pid);
    this.adapter.setPlayerInput(null);
    if (this.onHumanOverride) this.onHumanOverride();
  };

  private loop = (): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.loop);
    this.frameCount += 1;
    if (this.frameCount % 4 !== 0 || this.busy) return;
    if (this.adapter.mode() !== 'racing') return;
    void this.tick();
  };

  private async tick(): Promise<void> {
    this.busy = true;
    try {
      const states = this.adapter.getCarStates();
      const pid = this.adapter.playerId();
      const clock = this.adapter.raceInfo();
      const ctx = {
        raceTime: clock.raceTime,
        raceTimer: clock.raceTimer,
        carsAlive: states.filter((c) => c.alive).length,
      };
      if (this.seats.size > 0 && !states.some((s) => this.seats.has(s.id))) {
        // Race restarted with fresh car ids while running: seated ids no
        // longer exist. Drop them and stop instead of silently driving nobody.
        this.seats.clear();
        this.stop();
        this.onStaleSeats?.();
        return;
      }
      for (const [carId, driver] of this.seats) {
        if (!this.running) return;
        if (this.paused.has(carId)) continue;
        const st = states.find((c) => c.id === carId);
        if (!st || !st.alive) {
          if (carId !== pid) this.oppCache.delete(carId);
          continue;
        }
        const frame = driver.needsFrame ? this.capture.capture(carId, this.frameWidth, this.frameHeight, driver.view) : null;
        const obs = { carId, frame, vector: buildVector(states, carId, ctx), specVersion: 2 as const };
        let action: CanonicalAction | null;
        try {
          action = await driver.decide(obs);
        } catch (e) {
          // A throwing driver (e.g. ONNX shape mismatch) must not latch its
          // last action forever: clear the seat and surface the error.
          this.setSeatDriver(carId, null);
          this.onDriverError?.(carId, e instanceof Error ? e.message : String(e));
          continue;
        }
        if (!this.running || this.paused.has(carId)) continue;
        if (carId === pid) {
          this.adapter.setPlayerInput(action ? canonicalToPlayerInput(action, st.fwdSpeed) : null);
        } else if (action) {
          this.oppCache.set(carId, action);
        } else {
          this.oppCache.delete(carId);
        }
      }
    } finally {
      this.busy = false;
    }
  }
}
