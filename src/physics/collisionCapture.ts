import { S } from '../core/state';
import { boxInertia, kineticEnergy, predictNormalImpulse } from './impactMath';
import type { ImpactBodyLike, NormalImpulsePrediction, QuatLike, Vec3Like } from './impactMath';
import type { Car } from '../core/types';
import type * as CANNON from 'cannon-es';
// Debug instrumentation (?debug): turns cannon-es collision events into plain-data impact records and compares
// the solver's measured Δv/KE loss against impactMath.ts predictions. Applies no damage, touches no UI, and
// every entry point is a no-op when S.debug is off. cannon-es remains the motion authority; this only observes it.

const RING_SIZE = 16;       // substeps of history kept per car
const MAX_PENDING_AGE = 4;  // substeps to wait for the "after" snapshot
const MAX_RECORDS = 120;    // log records kept for console inspection

export interface CrashRecord {
  step: number;
  pair: string;
  closingSpeed: number;
  impulseN: number;
  predDeltaVA: number;
  measDeltaVA: number;
  predDeltaVB: number | null;
  measDeltaVB: number | null;
  deltaVErrA: number;
  keLossJ: number;
}

interface CarSnapshot {
  vel: Vec3Like;
  angVel: Vec3Like;
  quat: QuatLike;
  seq?: number;
}

interface PendingContact {
  step: number;
  carA: Car;
  carB: Car | null;
  snapA: CarSnapshot;
  snapB: CarSnapshot | null;
  predicted: NormalImpulsePrediction;
}

let enabled = false;
let attachedWorld: CANNON.World | null = null;
let seq = 0;                // completed internal steps (postStep count)
let dedupStep = -1;
const rings = new Map<number, Array<CarSnapshot | null>>();    // carId -> Array(RING_SIZE) of {seq, vel, angVel, quat}
const pending: PendingContact[] = [];         // contacts awaiting their "after" snapshot
const records: CrashRecord[] = [];         // finished plain-data log records
const seenThisStep = new Set<string>();

function copyVec(v: Vec3Like): Vec3Like { return { x: v.x, y: v.y, z: v.z }; }

function snapshotCar(car: Car): CarSnapshot {
  return {
    vel: copyVec(car.body.velocity),
    angVel: copyVec(car.body.angularVelocity),
    quat: { x: car.body.quaternion.x, y: car.body.quaternion.y, z: car.body.quaternion.z, w: car.body.quaternion.w },
  };
}

function ringFor(carId: number): Array<CarSnapshot | null> {
  let ring = rings.get(carId);
  if (!ring) { ring = new Array<CarSnapshot | null>(RING_SIZE).fill(null); rings.set(carId, ring); }
  return ring;
}

function snapshotAt(carId: number, targetSeq: number): CarSnapshot | null {
  const ring = rings.get(carId);
  if (!ring) return null;
  const slot = ring[targetSeq % RING_SIZE];
  return slot && slot.seq === targetSeq ? slot : null;
}

function onPostStep(): void {
  seq++;
  for (const car of S.cars) {
    const snap = snapshotCar(car);
    snap.seq = seq;
    ringFor(car.id)[seq % RING_SIZE] = snap;
  }
}

// Called once at the end of createWorld(); safe to re-call for a new world.
export function initCollisionCapture(): void {
  enabled = !!S.debug;
  const world = S.world!;
  if (!enabled || attachedWorld === world) return;
  attachedWorld = world;
  seq = 0; dedupStep = -1;
  rings.clear(); pending.length = 0; records.length = 0; seenThisStep.clear();
  world.addEventListener('postStep', onPostStep);
}

function bodyData(car: Car, snap: CarSnapshot): ImpactBodyLike {
  const dims = car.build.dims;
  return {
    massKg: car.stats.massKg,
    velocity: snap.vel,
    angVel: snap.angVel,
    quat: snap.quat,
    inertia: boxInertia(car.stats.massKg, dims.len, dims.wid),
  };
}

// Called synchronously from damage's collide handler (accepted hits only).
// Copies every value now: cannon contact objects are pooled, and the event object flips bodies between dispatches.
export function recordContact(carA: Car, carB: Car | null, c: CANNON.ContactEquation, carIsBi: boolean): void {
  if (!enabled || S.mode !== 'racing' || !S.world) return;
  const step = S.world.stepnumber;
  if (step !== dedupStep) { dedupStep = step; seenThisStep.clear(); }
  const keyA = carA.id, keyB = carB ? carB.id : 0;
  const dedupKey = Math.min(keyA, keyB) + ':' + Math.max(keyA, keyB);
  if (seenThisStep.has(dedupKey)) return; // one representative contact per pair per substep
  seenThisStep.add(dedupKey);

  const rA = copyVec(carIsBi ? c.ri : c.rj);
  const rB = carB ? copyVec(carIsBi ? c.rj : c.ri) : null;
  const sgn = carIsBi ? 1 : -1; // normal must point A→B; c.ni points out of c.bi
  let nx = c.ni.x * sgn, ny = c.ni.y * sgn, nz = c.ni.z * sgn;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;

  const snapA = snapshotCar(carA);
  const snapB = carB ? snapshotCar(carB) : null;
  const predicted = predictNormalImpulse(
    bodyData(carA, snapA), snapB ? bodyData(carB!, snapB) : null, rA, rB,
    { x: nx, y: ny, z: nz }, typeof c.restitution === 'number' ? c.restitution : 0.1);
  pending.push({ step, carA, carB, snapA, snapB, predicted });
}

// Called from main.ts after each world.step: pairs each pending contact with
// the snapshot from the NEXT completed substep and logs measured vs predicted.
export function flushCollisionCapture(): void {
  if (!enabled) return;
  for (let i = pending.length - 1; i >= 0; i--) {
    const p = pending[i];
    const afterA = snapshotAt(p.carA.id, p.step + 1);
    const afterB = p.carB ? snapshotAt(p.carB.id, p.step + 1) : null;
    if (!afterA || (p.carB && !afterB)) {
      if (seq - p.step > MAX_PENDING_AGE) pending.splice(i, 1); // dropped; logged nowhere
      continue;
    }
    pending.splice(i, 1);
    const dA = { x: afterA.vel.x - p.snapA.vel.x, y: afterA.vel.y - p.snapA.vel.y, z: afterA.vel.z - p.snapA.vel.z };
    const dB = p.carB && afterB
      ? { x: afterB.vel.x - p.snapB!.vel.x, y: afterB.vel.y - p.snapB!.vel.y, z: afterB.vel.z - p.snapB!.vel.z }
      : null;
    const mag = (v: Vec3Like | null) => v ? Math.hypot(v.x, v.y, v.z) : null;
    const errA = Math.hypot(dA.x - p.predicted.deltaV.a.x, dA.y - p.predicted.deltaV.a.y, dA.z - p.predicted.deltaV.a.z);
    const bodyA0 = bodyData(p.carA, p.snapA), bodyA1 = bodyData(p.carA, afterA);
    let keLoss = kineticEnergy(bodyA0) - kineticEnergy(bodyA1);
    if (p.carB) keLoss += kineticEnergy(bodyData(p.carB, p.snapB!)) - kineticEnergy(bodyData(p.carB, afterB!));
    const rec: CrashRecord = {
      step: p.step,
      pair: p.carB ? p.carA.id + '->' + p.carB.id : p.carA.id + '->wall',
      closingSpeed: +p.predicted.closingSpeed.toFixed(2),
      impulseN: Math.round(p.predicted.impulseN),
      predDeltaVA: +mag(p.predicted.deltaV.a)!.toFixed(2),
      measDeltaVA: +mag(dA)!.toFixed(2),
      predDeltaVB: p.carB ? +mag(p.predicted.deltaV.b)!.toFixed(2) : null,
      measDeltaVB: dB ? +mag(dB)!.toFixed(2) : null,
      deltaVErrA: +errA.toFixed(2),
      keLossJ: Math.round(keLoss),
    };
    records.push(rec);
    if (records.length > MAX_RECORDS) records.shift();
    console.log('[crashlab]', rec);
  }
}

// Plain-data records for console inspection via window.__steelMoney (debug only).
export function getCaptureRecords(): CrashRecord[] { return records; }
