import { save } from './save';
import type { GameState } from './types';
// The one mutable game-state object S. Modules read/write S directly.
export const S: GameState = {
  save,
  cfg: save.cfg,
  mode: 'garage', // garage | countdown | racing | finished
  debug: typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'),
  opponents: save.opponents || 8,
  cars: [], playerCar: null,
  world: null, carRoot: null,
  phys: { ground:null, chassis:null, wall:null },
  hitCooldowns: new Map(), carIdSeq: 0,
  raceTime: 0, raceTimer: 180, shake: 0, lastGear: 'NEUTRAL',
};
