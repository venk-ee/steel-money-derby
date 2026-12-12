import { S } from '../core/state';
import { persist } from '../core/save';
import { ensureAudio } from '../audio/audioEngine';
import { getRewardState } from '../physics/damage';
import { yawForDir } from '../physics/world';
import type { PlayerInput, SteelMoneySnapshot } from '../game/input';
import type { CarStateLike } from './vectorSpec';
import type * as THREE from 'three';

// The only agent file that reads or writes game internals (S, the save fields,
// the debug surface on window.__steelMoney). Everything else uses these plain
// functions or the shapes below.

export interface CarPose {
  pos: [number, number, number];
  quat: [number, number, number, number];
}

function steel() {
  const d = window.__steelMoney;
  if (!d) throw new Error('window.__steelMoney is missing; the agent page must attach the debug surface');
  return d;
}

// Forward (-Z) of a quaternion (x,y,z,w), without allocating cannon vectors.
function quatForwardXZ(x: number, y: number, z: number, w: number): [number, number] {
  return [-2 * (x * z + w * y), 2 * (x * x + y * y) - 1];
}

export function getCarStates(): CarStateLike[] {
  return S.cars.map((c) => {
    const q = c.body.quaternion;
    const [fx, fz] = quatForwardXZ(q.x, q.y, q.z, q.w);
    return {
      id: c.id,
      isPlayer: c.isPlayer,
      alive: c.alive,
      pos: [c.body.position.x, c.body.position.y, c.body.position.z],
      vel: [c.body.velocity.x, c.body.velocity.y, c.body.velocity.z],
      heading: yawForDir(fx, fz),
      upY: 1 - 2 * (q.x * q.x + q.z * q.z),
      damage: c.damage,
      panelDamage: c.panelDamage,
      engineCond: c.engineCond,
      boost: c.boost,
      tires: [...c.tires],
      fwdSpeed: c.fwdSpeed,
      wheelsOnGround: c.vehicle.numWheelsOnGround,
    };
  });
}

// Runs fn with the cars' visual body-feel pitch/roll zeroed, then restores
// them. The feel smoothing is driven by wall-clock time between steps, so
// capture renders (which take real time) would otherwise make training
// frames differ between otherwise identical episodes.
export function withFeelZeroed(fn: () => void): void {
  const saved: { bodyG: THREE.Object3D; x: number; z: number }[] = [];
  for (const c of S.cars) {
    const g = c.build.bodyG;
    saved.push({ bodyG: g, x: g.rotation.x, z: g.rotation.z });
    g.rotation.x = 0;
    g.rotation.z = 0;
  }
  try {
    fn();
  } finally {
    for (const s of saved) {
      s.bodyG.rotation.x = s.x;
      s.bodyG.rotation.z = s.z;
    }
  }
}

export function getCarPose(carId: number): CarPose | null {
  const car = S.cars.find((c) => c.id === carId);
  if (!car || !car.body) return null;
  const p = car.body.position;
  const q = car.body.quaternion;
  return { pos: [p.x, p.y, p.z], quat: [q.x, q.y, q.z, q.w] };
}

export function playerId(): number | null {
  return S.playerCar ? S.playerCar.id : null;
}

export function playerAlive(): boolean {
  return S.playerCar ? S.playerCar.alive : false;
}

export function mode(): string {
  return S.mode;
}

export function raceInfo(): { raceTime: number; raceTimer: number } {
  return { raceTime: S.raceTime, raceTimer: S.raceTimer };
}

export function getRewardTotal(): number {
  return S.playerCar ? getRewardState(S.playerCar).total : 0;
}

export function setPlayerInput(input: PlayerInput | null): void {
  steel().setInput(input);
}

export function stepSim(seconds: number): SteelMoneySnapshot {
  return steel().stepSim(seconds);
}

// Save fields captured on first adapter use; training restores them so it
// never banks scrap or carries damage into a human save (spec section 5).
interface BootSave {
  scrap: number;
  best: number;
  lastDamage: number;
  opponents: number;
}

let bootSave: BootSave | null = null;
let episodeWarmed = false;

function ensureBootCaptured(): BootSave {
  if (!bootSave) {
    bootSave = {
      scrap: S.save.scrap,
      best: S.save.best,
      lastDamage: S.save.lastDamage,
      opponents: S.opponents,
    };
  }
  return bootSave;
}

export function restoreSave(): void {
  const boot = ensureBootCaptured();
  S.save.scrap = boot.scrap;
  S.save.best = boot.best;
  S.save.lastDamage = boot.lastDamage;
  S.opponents = boot.opponents;
  persist();
}

// Replicates the game's resetEpisode sequencing (main.ts) with one change:
// after each exit to the garage, the captured save is restored and
// lastDamage is zeroed, so the spawn engine condition is 100 and no reward
// scrap or damage leaks into the next episode (spec section 5).
export function resetTrainEpisode(seed?: number, opponents?: number): void {
  ensureBootCaptured();
  const dbg = steel();
  const seedGiven = seed !== undefined && Number.isFinite(seed);

  dbg.setInput(null);
  dbg.exitToGarage();
  ensureAudio();
  restoreSave();
  S.save.lastDamage = 0;

  if (seedGiven && !episodeWarmed) {
    // First seeded derby construction draws extra Math.random values (THREE
    // object creation); one throwaway cycle makes episode 1 match later ones.
    episodeWarmed = true;
    dbg.startDerby();
    dbg.exitToGarage();
    restoreSave();
    S.save.lastDamage = 0;
  }

  if (seedGiven) dbg.reseed(Math.trunc(seed as number));
  S.carIdSeq = 0;
  if (opponents !== undefined && Number.isFinite(opponents)) {
    S.opponents = Math.max(0, Math.trunc(opponents));
  }
  S.save.lastDamage = 0;
  dbg.startDerby();
}
