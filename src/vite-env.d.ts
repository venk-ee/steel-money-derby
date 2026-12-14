/// <reference types="vite/client" />

import type * as THREE from 'three';
import type { GameState } from './core/types';
import type { PlayerInput, SteelMoneySnapshot } from './game/input';

// Debug handles main.ts attaches to window (see ?debug in state.ts).
interface SteelMoneyDebug {
  S: GameState;
  renderer: THREE.WebGLRenderer;
  startDerby: () => void;
  exitToGarage: () => void;
  crashRecords: () => unknown;
  audioState: () => unknown;
  snapshot: () => SteelMoneySnapshot;
  setInput: (o: Partial<PlayerInput> | null) => void;
  teleportPlayer: (x: number, z: number, yaw?: number) => void;
  setTimeScale: (x: number) => void;
  reseed: (n: number) => void;
  resetEpisode: (seed?: number) => void;
  stepSim: (seconds: number) => SteelMoneySnapshot;
  setHeadless: (on: boolean) => void;
  setTrainingPause: (on: boolean) => void;
  resetSimClock: () => void;
}

declare global {
  interface Window {
    __gameBooted?: boolean;
    __steelMoney?: SteelMoneyDebug;
  }
}
