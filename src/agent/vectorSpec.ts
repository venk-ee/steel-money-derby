import { ARENA } from '../core/parts';

export const OBS_SPEC_VERSION = 2;

// Plain per-car state fed into buildVector (adapter reads S.cars directly).
export type PanelDamageLike = {
  nose: number; hood: number; fenderFL: number; fenderFR: number;
  doorL: number; doorR: number; roof: number; rear: number;
  wheelFL: number; wheelFR: number; wheelRL: number; wheelRR: number;
};

export interface CarStateLike {
  id: number;
  isPlayer: boolean;
  alive: boolean;
  pos: [number, number, number];
  vel: [number, number, number];
  heading: number;
  upY: number;
  damage: number;
  panelDamage: PanelDamageLike | null;
  engineCond: number;
  boost: number;
  tires: number[];
  fwdSpeed: number;
  wheelsOnGround: number;
}

export interface VectorCtx {
  raceTime: number;
  raceTimer: number;
  carsAlive: number;
}

// Exactly 58 fields, in spec section 4 order. v2 (indices 46..57) appends, per
// nearest-opponent slot, ego-frame relative velocity (right/fwd) and relative
// heading (sin/cos) — the interception channels v1 lacked. v1 indices unchanged.
export const VECTOR_FIELDS = [
  'egoFwdSpeed', 'egoSpeed', 'egoDamage', 'engineCond', 'boost', 'tireMin', 'tireAvg',
  'upY', 'wheelsOnGround', 'alive', 'raceTime', 'raceTimer', 'carsAlive',
  'centerDist', 'centerRight', 'centerFwd', 'headingToCenterSin', 'headingToCenterCos', 'wallDist',
  'panelDamage.nose', 'panelDamage.hood', 'panelDamage.fenderFL', 'panelDamage.fenderFR',
  'panelDamage.doorL', 'panelDamage.doorR', 'panelDamage.roof', 'panelDamage.rear',
  'panelDamage.wheelFL', 'panelDamage.wheelFR', 'panelDamage.wheelRL', 'panelDamage.wheelRR',
  'opp0Right', 'opp0Fwd', 'opp0Dist', 'opp0Closing', 'opp0Present',
  'opp1Right', 'opp1Fwd', 'opp1Dist', 'opp1Closing', 'opp1Present',
  'opp2Right', 'opp2Fwd', 'opp2Dist', 'opp2Closing', 'opp2Present',
  'opp0VelRight', 'opp0VelFwd', 'opp0HeadingSin', 'opp0HeadingCos',
  'opp1VelRight', 'opp1VelFwd', 'opp1HeadingSin', 'opp1HeadingCos',
  'opp2VelRight', 'opp2VelFwd', 'opp2HeadingSin', 'opp2HeadingCos',
] as const;

export type VectorFieldName = (typeof VECTOR_FIELDS)[number];

// Single source for the observation width (spec section 4).
export const VECTOR_DIM = VECTOR_FIELDS.length;

export const VECTOR_INDEX = VECTOR_FIELDS.reduce<Record<string, number>>((acc, name, i) => {
  acc[name] = i;
  return acc;
}, {}) as Record<VectorFieldName, number>;

const PANEL_KEYS = [
  'nose', 'hood', 'fenderFL', 'fenderFR', 'doorL', 'doorR',
  'roof', 'rear', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR',
] as const;

function num(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

// Pure: builds the 58-float ego-frame vector (spec section 4).
// Ego forward F is the flattened heading direction; fallback (0,-1).
export function buildVector(carStates: readonly CarStateLike[], egoId: number, ctx: VectorCtx): number[] {
  const out = new Array<number>(VECTOR_DIM).fill(0);
  const ego = carStates.find((c) => c.id === egoId);
  if (!ego) return out;

  let fx = -Math.sin(ego.heading);
  let fz = -Math.cos(ego.heading);
  const fl = Math.hypot(fx, fz);
  if (fl < 1e-9 || !Number.isFinite(fl)) { fx = 0; fz = -1; } else { fx /= fl; fz /= fl; }
  const rx = -fz;
  const rz = fx;

  const vx = num(ego.vel[0]);
  const vz = num(ego.vel[2]);
  const px = num(ego.pos[0]);
  const pz = num(ego.pos[2]);

  const tires = ego.tires.length > 0 ? ego.tires : [0];
  let tireMin = Infinity;
  let tireSum = 0;
  for (const t of tires) {
    const tv = num(t);
    if (tv < tireMin) tireMin = tv;
    tireSum += tv;
  }

  out[0] = num(ego.fwdSpeed) / 30;
  out[1] = Math.hypot(vx, vz) / 30;
  out[2] = num(ego.damage) / 100;
  out[3] = num(ego.engineCond) / 100;
  out[4] = num(ego.boost) / 100;
  out[5] = tireMin / 100;
  out[6] = (tireSum / tires.length) / 100;
  out[7] = num(ego.upY);
  out[8] = num(ego.wheelsOnGround) / 4;
  out[9] = ego.alive ? 1 : 0;
  out[10] = num(ctx.raceTime) / 180;
  out[11] = num(ctx.raceTimer) / 180;
  out[12] = num(ctx.carsAlive) / 12;

  const dcx = -px;
  const dcz = -pz;
  out[13] = Math.hypot(dcx, dcz) / 70;
  out[14] = (dcx * rx + dcz * rz) / 70;
  out[15] = (dcx * fx + dcz * fz) / 70;
  const yawToCenter = Math.atan2(-dcx, -dcz);
  const dh = yawToCenter - ego.heading;
  out[16] = Math.sin(dh);
  out[17] = Math.cos(dh);
  out[18] = Math.min(ARENA.hw - Math.abs(px), ARENA.hd - Math.abs(pz)) / 50;

  const pd = ego.panelDamage;
  for (let i = 0; i < PANEL_KEYS.length; i++) {
    out[19 + i] = (pd ? num(pd[PANEL_KEYS[i]]) : 0) / 100;
  }

  const opps: { dx: number; dz: number; dist: number; closing: number; velRight: number; velFwd: number; headSin: number; headCos: number }[] = [];
  for (const c of carStates) {
    if (c.id === egoId || !c.alive) continue;
    const dx = num(c.pos[0]) - px;
    const dz = num(c.pos[2]) - pz;
    const dist = Math.hypot(dx, dz);
    const rvx = num(c.vel[0]) - vx;
    const rvz = num(c.vel[2]) - vz;
    const closing = dist > 0 ? -((dx * rvx + dz * rvz) / dist) : 0;
    const dh = num(c.heading) - num(ego.heading);
    opps.push({
      dx, dz, dist, closing,
      velRight: (rvx * rx + rvz * rz) / 30,
      velFwd: (rvx * fx + rvz * fz) / 30,
      headSin: Math.sin(dh),
      headCos: Math.cos(dh),
    });
  }
  opps.sort((a, b) => a.dist - b.dist);

  for (let s = 0; s < 3; s++) {
    const base = 31 + s * 5;
    const o = opps[s];
    if (!o) break;
    out[base] = (o.dx * rx + o.dz * rz) / 50;
    out[base + 1] = (o.dx * fx + o.dz * fz) / 50;
    out[base + 2] = o.dist / 100;
    out[base + 3] = o.closing / 30;
    out[base + 4] = 1;
    const base2 = 46 + s * 4;
    out[base2] = o.velRight;
    out[base2 + 1] = o.velFwd;
    out[base2 + 2] = o.headSin;
    out[base2 + 3] = o.headCos;
  }
  return out;
}
