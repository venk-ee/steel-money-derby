import { clamp } from '../core/utils';
import { S } from '../core/state';
import { ensureAudio } from '../audio/audioEngine';
import type { Car } from '../core/types';

// Keyboard + touch input state. readPlayerInput() returns smoothed drive intent;
// one-shot actions (camera, reset, horn, mute, escape) go through bindInput() hooks.

export interface KeyState {
  up: boolean; down: boolean; left: boolean; right: boolean; hb: boolean; boost: boolean;
  [key: string]: boolean;
}

export interface InputHooks {
  onCameraToggle?: () => void;
  onResetCar?: () => void;
  onHorn?: () => void;
  onMuteToggle?: () => void;
  onEscape?: () => void;
}

export interface PlayerInput {
  throttle: number;
  steer: number;
  brake: boolean;
  handbrake: boolean;
  boosting: boolean;
}

export const keys: KeyState = { up: false, down: false, left: false, right: false, hb: false, boost: false };
let steerCur = 0;

export function resetInput() {
  keys.up = keys.down = keys.left = keys.right = keys.hb = keys.boost = false;
  steerCur = 0;
}

export function bindInput(hooks: InputHooks = {}) {
  addEventListener('keydown', (e) => {
    if (e.target && ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA')) {
      if (e.code !== 'Escape') return;
      (e.target as HTMLElement).blur();
      return;
    }
    const c = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(c)) e.preventDefault();
    if (c === 'KeyW' || c === 'ArrowUp') keys.up = true;
    if (c === 'KeyS' || c === 'ArrowDown') keys.down = true;
    if (c === 'KeyA' || c === 'ArrowLeft') keys.left = true;
    if (c === 'KeyD' || c === 'ArrowRight') keys.right = true;
    if (c === 'Space') keys.hb = true;
    if (c === 'ShiftLeft' || c === 'ShiftRight') keys.boost = true;
    if (c === 'KeyC' && !e.repeat) hooks.onCameraToggle && hooks.onCameraToggle();
    if (c === 'KeyR' && !e.repeat) hooks.onResetCar && hooks.onResetCar();
    if (c === 'KeyH' && !e.repeat) hooks.onHorn && hooks.onHorn();
    if (c === 'KeyM' && !e.repeat) hooks.onMuteToggle && hooks.onMuteToggle();
    if (c === 'Escape') hooks.onEscape && hooks.onEscape();
  });

  addEventListener('keyup', (e) => {
    const c = e.code;
    if (c === 'KeyW' || c === 'ArrowUp') keys.up = false;
    if (c === 'KeyS' || c === 'ArrowDown') keys.down = false;
    if (c === 'KeyA' || c === 'ArrowLeft') keys.left = false;
    if (c === 'KeyD' || c === 'ArrowRight') keys.right = false;
    if (c === 'Space') keys.hb = false;
    if (c === 'ShiftLeft' || c === 'ShiftRight') keys.boost = false;
  });

  // A swallowed keyup on focus loss would otherwise stick keys forever.
  addEventListener('blur', resetInput);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetInput();
  });

  document.querySelectorAll<HTMLButtonElement>('.tBtn').forEach((b) => {
    const k = b.dataset.k!;
    const on = (e: PointerEvent) => { e.preventDefault(); keys[k] = true; b.classList.add('on'); ensureAudio(); };
    const off = (e: PointerEvent) => { e.preventDefault(); keys[k] = false; b.classList.remove('on'); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointerleave', off);
    b.addEventListener('pointercancel', off);
  });
}

// Returns the player's drive intent for this frame (smoothed steering included).
export function readPlayerInput(dt: number, player: Car): PlayerInput {
  const target = (keys.left ? 1 : 0) + (keys.right ? -1 : 0); // + = left (car faces -Z)
  const rate = target !== 0 ? 5.5 : 8;
  steerCur += clamp(target - steerCur, -rate * dt, rate * dt);

  let throttle = 0, brake = false;
  if (keys.up) throttle = 1;
  if (keys.down) {
    if (player && player.fwdSpeed > 0.8) brake = true;
    else throttle = -1;
  }

  let boosting = false;
  if (keys.boost && keys.up && player && player.boost > 1 && player.alive) {
    boosting = true;
    player.boost = clamp(player.boost - dt * 38, 0, 100);
  }

  S.lastGear = brake ? 'BRAKE' : (throttle > 0 ? 'DRIVE' : (throttle < 0 ? 'REVERSE' : 'NEUTRAL'));
  if (keys.hb) S.lastGear = 'HANDBRAKE';

  return { throttle, steer: steerCur, brake, handbrake: keys.hb, boosting };
}
