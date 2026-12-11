import { BODIES, BUMPERS_F, BUMPERS_R, CAGES, DRIVES, ENGINES, TIRES } from './parts.js';
// Loads and persists the player save. Only this module reads/writes localStorage.
const SAVE_KEY = 'steelMoneyDerbyV1';
export const DEF_CFG = { body:'muscle', engine:'v8', drive:'rwd', front:'steel', rear:'steel', cage:'basic', tires:'knobby', color:'#2563eb', accent:'#f97316', number:'404', name:'BEER RUNNER', rust:35 };
export const save = { cfg:{...DEF_CFG}, scrap:1500, owned:{}, lastDamage:0, best:0, opponents:8, sound:true };

const isPlainObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);
// hasOwnProperty (not `in`) so ids like "constructor"/"__proto__" can't pass via the prototype chain.
const pickId = (catalog, id, fallback) => Object.prototype.hasOwnProperty.call(catalog, id) ? id : fallback;
const finiteClamp = (v, min, max, fallback) => Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function sanitizeCfg(rawCfg) {
  const src = isPlainObject(rawCfg) ? rawCfg : {};
  return {
    body: pickId(BODIES, src.body, DEF_CFG.body),
    engine: pickId(ENGINES, src.engine, DEF_CFG.engine),
    drive: pickId(DRIVES, src.drive, DEF_CFG.drive),
    front: pickId(BUMPERS_F, src.front, DEF_CFG.front),
    rear: pickId(BUMPERS_R, src.rear, DEF_CFG.rear),
    cage: pickId(CAGES, src.cage, DEF_CFG.cage),
    tires: pickId(TIRES, src.tires, DEF_CFG.tires),
    color: HEX_COLOR.test(src.color) ? src.color : DEF_CFG.color,
    accent: HEX_COLOR.test(src.accent) ? src.accent : DEF_CFG.accent,
    number: String(src.number ?? DEF_CFG.number).replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 3),
    name: String(src.name ?? DEF_CFG.name).replace(/[<>]/g, '').slice(0, 14),
    rust: finiteClamp(src.rust, 0, 100, DEF_CFG.rust),
  };
}

try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) {
    const s = JSON.parse(raw);
    if (isPlainObject(s)) {
      save.cfg = sanitizeCfg(s.cfg);
      save.scrap = Number.isFinite(s.scrap) && s.scrap >= 0 ? Math.floor(s.scrap) : 1500;
      save.owned = isPlainObject(s.owned) ? s.owned : {};
      save.lastDamage = finiteClamp(s.lastDamage, 0, 100, 0);
      save.best = Number.isFinite(s.best) && s.best >= 0 ? Math.floor(s.best) : 0;
      save.opponents = [5, 8, 11].includes(s.opponents) ? s.opponents : 8;
      save.sound = s.sound !== false;
    }
  }
} catch { /* fresh save */ }
export function persist(){ try{ localStorage.setItem(SAVE_KEY, JSON.stringify(save)); }catch{} }
