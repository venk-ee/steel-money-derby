// Headless checks for src/physics/impactMath.ts: `npm run crashlab`.
// No game imports — the math module is intentionally dependency-free.
import { pointVelocity, worldToBody, boxInertia, kineticEnergy, predictNormalImpulse } from '../src/physics/impactMath';

let failures = 0;
function approx(name: string, actual: number, expected: number, tol = 1e-6){
  const ok = Math.abs(actual - expected) <= tol;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: actual=${actual} expected=${expected}`);
  if (!ok) failures++;
}
const mag = (v: { x: number; y: number; z: number }) => Math.hypot(v.x, v.y, v.z);
const IDQ = { x: 0, y: 0, z: 0, w: 1 };
const body = (massKg: number, vx: number, inertia = boxInertia(massKg, 5, 2)) => ({
  massKg, velocity: { x: vx, y: 0, z: 0 }, angVel: { x: 0, y: 0, z: 0 }, quat: IDQ, inertia,
});
const N = { x: 1, y: 0, z: 0 }; // A→B along +X

// 1. Point velocity with spin: ω=(0,2,0), r=(1,0,0) → ω×r = (0,0,-2)
const pv = pointVelocity({ x: 0, y: 0, z: 0 }, { x: 0, y: 2, z: 0 }, { x: 1, y: 0, z: 0 });
approx('pointVelocity x (yaw spin)', pv.x, 0);
approx('pointVelocity z (yaw spin)', pv.z, -2);

// 2. Centred equal-mass inline: μ=500, closing 10, e=0.1 → J=5500, Δv=∓5.5
let p = predictNormalImpulse(body(1000, 10), body(1000, 0), { x: 2, y: 0, z: 0 }, { x: -2, y: 0, z: 0 }, N, 0.1);
approx('equal-mass closing', p.closingSpeed, 10);
approx('equal-mass impulseN', p.impulseN, 5500);
approx('equal-mass ΔvA', p.deltaV.a.x, -5.5);
approx('equal-mass ΔvB', p.deltaV.b!.x, 5.5);

// 3. Heavy vs light: momentum magnitudes equal, ratio = inverse mass ratio
p = predictNormalImpulse(body(1900, 10), body(1120, 0), { x: 2, y: 0, z: 0 }, { x: -2, y: 0, z: 0 }, N, 0.1);
approx('heavy/light momentum balance', 1900 * Math.abs(p.deltaV.a.x), 1120 * Math.abs(p.deltaV.b!.x), 1e-6);
approx('heavy/light Δv ratio', Math.abs(p.deltaV.b!.x / p.deltaV.a.x), 1900 / 1120, 1e-9);

// 4. Wall: Δv = -(1+e)·v along the normal
p = predictNormalImpulse(body(1500, 10), null, { x: 2, y: 0, z: 0 }, null, N, 0.1);
approx('wall ΔvA', p.deltaV.a.x, -11);
approx('wall ΔvB is null', p.deltaV.b === null ? 0 : 1, 0);

// 5. Offset corner hit: smaller Jn than the same hit centred (effective mass)
const centred = predictNormalImpulse(body(1500, 10), body(1500, 0), { x: 2, y: 0, z: 0 }, { x: -2, y: 0, z: 0 }, N, 0.1);
const corner = predictNormalImpulse(body(1500, 10), body(1500, 0), { x: 2, y: 0, z: -2.5 }, { x: -2, y: 0, z: -2.5 }, N, 0.1);
console.log(`INFO  corner Jn=${corner.impulseN.toFixed(1)} < centred Jn=${centred.impulseN.toFixed(1)}: ${corner.impulseN < centred.impulseN ? 'PASS' : 'FAIL'}`);
if (!(corner.impulseN < centred.impulseN && corner.impulseN > 0)) failures++;

// 6. Separating bodies: no impulse
p = predictNormalImpulse(body(1000, -5), body(1000, 5), { x: 2, y: 0, z: 0 }, { x: -2, y: 0, z: 0 }, N, 0.1);
approx('separating impulse', p.impulseN, 0);

// 7. Kinetic energy: translation and pure yaw
approx('KE translation', kineticEnergy(body(1000, 10)), 50000);
const yawBody = { ...body(1500, 0), angVel: { x: 0, y: 2, z: 0 } };
approx('KE yaw', kineticEnergy(yawBody), 0.5 * boxInertia(1500, 5, 2).y * 4, 1e-6);

// 8. Predicted KE loss for the equal-mass inline case (closed form ½μv²(1-e²)... on CG velocities)
const a0 = body(1000, 10), b0 = body(1000, 0);
p = predictNormalImpulse(a0, b0, { x: 2, y: 0, z: 0 }, { x: -2, y: 0, z: 0 }, N, 0.1);
const vA1 = { x: a0.velocity.x + p.deltaV.a.x, y: 0, z: 0 };
const vB1 = { x: b0.velocity.x + p.deltaV.b!.x, y: 0, z: 0 };
const keAfter = 0.5 * 1000 * mag(vA1) ** 2 + 0.5 * 1000 * mag(vB1) ** 2;
approx('equal-mass KE loss', kineticEnergy(a0) + kineticEnergy(b0) - keAfter, 0.5 * 500 * 100 * (1 - 0.01), 1e-6);

// 9. worldToBody direction (generic orientations — identity quats hide bugs).
// q90Y is Ry(+90°) body→world; world→body is Ry(-90°): (1,0,0)→(0,0,1), (0,0,1)→(-1,0,0).
const q90Y = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };
const r90a = worldToBody({ x: 1, y: 0, z: 0 }, q90Y);
approx('worldToBody 90Y x→z', r90a.z, 1);
approx('worldToBody 90Y x→x', r90a.x, 0);
const r90b = worldToBody({ x: 0, y: 0, z: 1 }, q90Y);
approx('worldToBody 90Y z→-x', r90b.x, -1);
// 45° about Y: (1,0,1) → (0,0,√2)
const q45Y = { x: 0, y: Math.sin(Math.PI / 8), z: 0, w: Math.cos(Math.PI / 8) };
const r45 = worldToBody({ x: 1, y: 0, z: 1 }, q45Y);
approx('worldToBody 45Y mixed x', r45.x, 0);
approx('worldToBody 45Y mixed z', r45.z, Math.SQRT2);
// KE under generic orientation: ω=(2,0,2) at 45°Y → ω_body=(0,0,2√2) → ½·Iz·8
const genBody = { massKg: 1500, velocity: { x: 0, y: 0, z: 0 }, angVel: { x: 2, y: 0, z: 2 }, quat: q45Y, inertia: boxInertia(1500, 5, 2) };
approx('KE generic orientation', kineticEnergy(genBody), 0.5 * boxInertia(1500, 5, 2).z * 8, 1e-3);

console.log(failures ? `\n${failures} FAILURE(S)` : '\nAll crashlab checks passed.');
process.exit(failures ? 1 : 0);
