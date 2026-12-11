import { BODIES, BUMPERS_F, BUMPERS_R, CAGES, DRIVES, ENGINES, TIRES } from './parts';
import type { CarConfig, SaveData } from './types';
// Loads and persists the player save. Only this module reads/writes localStorage.
const SAVE_KEY = 'steelMoneyDerbyV1';
export const DEF_CFG: CarConfig = { body:'muscle', engine:'v8', drive:'rwd', front:'steel', rear:'steel', cage:'basic', tires:'knobby', color:'#2563eb', accent:'#f97316', number:'404', name:'BEER RUNNER', rust:35 };
export const save: SaveData = { cfg:{...DEF_CFG}, scrap:1500, owned:{}, lastDamage:0, best:0, opponents:8, sound:true };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
// hasOwnProperty (not `in`) so ids like "constructor"/"__proto__" can't pass via the prototype chain.
const pickId = <C extends object, K extends keyof C>(catalog: C, id: unknown, fallback: K): K => Object.prototype.hasOwnProperty.call(catalog, id as PropertyKey) ? (id as K) : fallback;
const finiteClamp = (v: unknown, min: number, max: number, fallback: number): number => Number.isFinite(v) ? Math.min(max, Math.max(min, v as number)) : fallback;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const pickColor = (v: unknown, fallback: string): string => HEX_COLOR.test(v as string) ? (v as string) : fallback;
const nonNegativeFloor = (v: unknown, fallback: number): number => Number.isFinite(v) && (v as number) >= 0 ? Math.floor(v as number) : fallback;

function sanitizeCfg(rawCfg: unknown): CarConfig {
  const src: Record<string, unknown> = isPlainObject(rawCfg) ? rawCfg : {};
  return {
    body: pickId(BODIES, src.body, DEF_CFG.body),
    engine: pickId(ENGINES, src.engine, DEF_CFG.engine),
    drive: pickId(DRIVES, src.drive, DEF_CFG.drive),
    front: pickId(BUMPERS_F, src.front, DEF_CFG.front),
    rear: pickId(BUMPERS_R, src.rear, DEF_CFG.rear),
    cage: pickId(CAGES, src.cage, DEF_CFG.cage),
    tires: pickId(TIRES, src.tires, DEF_CFG.tires),
    color: pickColor(src.color, DEF_CFG.color),
    accent: pickColor(src.accent, DEF_CFG.accent),
    number: String(src.number ?? DEF_CFG.number).replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 3),
    name: String(src.name ?? DEF_CFG.name).replace(/[<>]/g, '').slice(0, 14),
    rust: finiteClamp(src.rust, 0, 100, DEF_CFG.rust),
  };
}

try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) {
    const s: unknown = JSON.parse(raw);
    if (isPlainObject(s)) {
      save.cfg = sanitizeCfg(s.cfg);
      save.scrap = nonNegativeFloor(s.scrap, 1500);
      save.owned = isPlainObject(s.owned) ? (s.owned as Record<string, boolean>) : {};
      save.lastDamage = finiteClamp(s.lastDamage, 0, 100, 0);
      save.best = nonNegativeFloor(s.best, 0);
      save.opponents = [5, 8, 11].includes(s.opponents as number) ? (s.opponents as number) : 8;
      save.sound = s.sound !== false;
    }
  }
} catch { /* fresh save */ }
export function persist(): void { try{ localStorage.setItem(SAVE_KEY, JSON.stringify(save)); }catch{} }
