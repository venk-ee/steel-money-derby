import { clamp } from '../core/utils';
import { S } from '../core/state';
import { ensureAudio } from '../audio/audioEngine';
import type { Car, GameMode, PanelDamage } from '../core/types';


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

// Plain JSON-safe shapes returned by the ?debug snapshot() in main.ts.
export interface SteelMoneySnapshotCar {
  id: number;
  isPlayer: boolean;
  alive: boolean;
  pos: [number, number, number];
  vel: [number, number, number];
  damage: number;
  panelDamage: PanelDamage | null;
  upY: number;
  points: number;
  kos: number;
  name: string;
}

// Dense RL reward channel (cumulative; see damage.ts getRewardState).
export interface SteelMoneySnapshotReward {
  total: number;
  dealt: number;
  taken: number;
  kos: number;
}

export interface SteelMoneySnapshotPlayer {
  id: number;
  alive: boolean;
  pos: [number, number, number];
  vel: [number, number, number];
  fwdSpeed: number;
  speedMph: number;
  gear: string;
  heading: number;
  damage: number;
  panelDamage: PanelDamage | null;
  upY: number;
  wheelsOnGround: number;
  boosting: boolean;
  engineCond: number;
  tires: number[];
  boost: number;
  points: number;
  kos: number;
  aliveCount: number;
  reward: SteelMoneySnapshotReward;
}

export interface SteelMoneySnapshotNearest {
  id: number;
  relPos: [number, number];
  dist: number;
  closingSpeed: number;
}

export interface SteelMoneySnapshot {
  mode: GameMode;
  raceTime: number;
  raceTimer: number;
  opponents: number;
  timeScale: number;
  headless: boolean;
  carsAlive: number;
  nearestOpponent: SteelMoneySnapshotNearest | null;
  centerDist: number | null;
  headingToCenter: number | null;
  player: SteelMoneySnapshotPlayer | null;
  cars: SteelMoneySnapshotCar[];
}

export const keys: KeyState = { up: false, down: false, left: false, right: false, hb: false, boost: false };
let steerCur = 0;
let storedHooks: InputHooks = {};
let inputOverride: Partial<PlayerInput> | null = null;
let gpPrevCam = false;
let gpPrevHorn = false;

// Installs (or clears, with null) a sandbox input override used by readPlayerInput.
export function setInputOverride(o: Partial<PlayerInput> | null) {
  inputOverride = o ? { ...o } : null;
}

export function resetInput() {
  keys.up = keys.down = keys.left = keys.right = keys.hb = keys.boost = false;
  steerCur = 0;
}

export function bindInput(hooks: InputHooks = {}) {
  storedHooks = hooks;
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
// Keyboard/touch (existing keys state) is merged with the first connected
// gamepad, if any, and then with the optional sandbox override (setInputOverride).
export function readPlayerInput(dt: number, player: Car): PlayerInput {
  // Gamepad polling: standard mapping, feature-detected so browsers without
  // the Gamepad API behave exactly as before.
  let gpSteer = 0;
  let gpSteerActive = false;
  let gpPos = 0;
  let gpNeg = 0;
  let gpBrake = false;
  let gpHandbrake = false;
  let gpBoost = false;
  let pad: Gamepad | null = null;
  if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
    const pads = navigator.getGamepads();
    for (const p of pads) {
      if (p) { pad = p; break; }
    }
  }
  if (pad) {
    const btnAt = (i: number) => (pad && pad.buttons && pad.buttons[i] ? pad.buttons[i] : null);
    const btnVal = (i: number) => {
      const b = btnAt(i);
      if (!b) return 0;
      const v = Number.isFinite(b.value) ? b.value : (b.pressed ? 1 : 0);
      return clamp(v, 0, 1);
    };
    const btnPressed = (i: number) => {
      const b = btnAt(i);
      return !!(b && b.pressed);
    };
    const ax = pad.axes && pad.axes.length > 0 ? pad.axes[0] : 0;
    if (Number.isFinite(ax) && Math.abs(ax) > 0.12) {
      gpSteer = clamp(-ax, -1, 1); // stick right is +, game steer + is left (car faces -Z)
      gpSteerActive = true;
    }
    gpPos = btnVal(7); // RT: analog throttle
    const lt = btnVal(6); // LT: brake while moving forward, else reverse
    if (lt > 0) {
      if (player && player.fwdSpeed > 0.8) gpBrake = true;
      else gpNeg = -lt;
    }
    gpHandbrake = btnPressed(4); // LB
    gpBoost = btnPressed(5); // RB
    const cam = btnPressed(3); // Y: camera on rising edge
    if (cam && !gpPrevCam) storedHooks.onCameraToggle && storedHooks.onCameraToggle();
    gpPrevCam = cam;
    const horn = btnPressed(2); // X: horn on rising edge
    if (horn && !gpPrevHorn) storedHooks.onHorn && storedHooks.onHorn();
    gpPrevHorn = horn;
  } else {
    gpPrevCam = false;
    gpPrevHorn = false;
  }

  const kbTarget = (keys.left ? 1 : 0) + (keys.right ? -1 : 0); // + = left (car faces -Z)
  const target = gpSteerActive ? gpSteer : kbTarget;
  const rate = target !== 0 ? 5.5 : 8;
  steerCur += clamp(target - steerCur, -rate * dt, rate * dt);
  let steer = steerCur;

  let kbThrottle = 0, kbBrake = false;
  if (keys.up) kbThrottle = 1;
  if (keys.down) {
    if (player && player.fwdSpeed > 0.8) kbBrake = true;
    else kbThrottle = -1;
  }
  // Forward parts take the max, reverse parts take the min (most negative).
  let throttle = Math.max(kbThrottle > 0 ? kbThrottle : 0, gpPos)
    + Math.min(kbThrottle < 0 ? kbThrottle : 0, gpNeg);
  let brake = kbBrake || gpBrake;
  let handbrake = keys.hb || gpHandbrake;
  let boostReq = keys.boost || gpBoost;
  let boostForward = keys.up || gpPos > 0;

  // Sandbox override: defined fields replace the computed device values.
  if (inputOverride) {
    if (inputOverride.throttle !== undefined && Number.isFinite(inputOverride.throttle)) {
      throttle = clamp(inputOverride.throttle, -1, 1);
    }
    if (inputOverride.steer !== undefined && Number.isFinite(inputOverride.steer)) {
      steer = clamp(inputOverride.steer, -1, 1);
      steerCur = steer;
    }
    if (inputOverride.brake !== undefined) brake = inputOverride.brake;
    if (inputOverride.handbrake !== undefined) handbrake = inputOverride.handbrake;
    if (inputOverride.boosting !== undefined) {
      boostReq = inputOverride.boosting;
      boostForward = throttle > 0;
    }
  }

  let boosting = false;
  if (boostReq && boostForward && player && player.boost > 1 && player.alive) {
    boosting = true;
    player.boost = clamp(player.boost - dt * 38, 0, 100);
  }

  S.lastGear = brake ? 'BRAKE' : (throttle > 0 ? 'DRIVE' : (throttle < 0 ? 'REVERSE' : 'NEUTRAL'));
  if (handbrake) S.lastGear = 'HANDBRAKE';

  return { throttle, steer, brake, handbrake, boosting };
}
