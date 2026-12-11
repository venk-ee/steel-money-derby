/// <reference types="vite/client" />

import type { GameState } from './core/types';

// Debug handles main.ts attaches to window (see ?debug in state.ts).
interface SteelMoneyDebug {
  S: GameState;
  startDerby: () => void;
  exitToGarage: () => void;
  crashRecords: () => unknown;
  audioState: () => unknown;
}

declare global {
  interface Window {
    __gameBooted?: boolean;
    __steelMoney?: SteelMoneyDebug;
  }
}
