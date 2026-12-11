// Pure impact math in SI units (kg, m, s, N·s, J). No imports, so tools/crashlab.mjs can test it headlessly.
// Vectors are plain {x,y,z}; quaternions are plain {x,y,z,w} in body→world convention (cannon-es/three.js), assumed unit length.
// Inertia is diagonal in the body frame: {x,y,z}. Body inputs are {massKg, velocity, angVel, quat, inertia}; velocity/angVel are world-frame, and mass and every inertia component must be > 0 with all values finite (callers guarantee this).
// Predicts NORMAL impulse and linear Δv only — tangential/friction impulse and Δω are ignored. It cross-checks the solver's measured Δv; it does not replace it.

// v(P) = v(CG) + ω × r, where r is CG→P in world space.
export function pointVelocity(velocity, angVel, r){
  return {
    x: velocity.x + angVel.y * r.z - angVel.z * r.y,
    y: velocity.y + angVel.z * r.x - angVel.x * r.z,
    z: velocity.z + angVel.x * r.y - angVel.y * r.x,
  };
}

// Rotate a world vector into the body frame (inverse quaternion rotation).
// Forward rotation by q would be v + q.w*t + q.xyz×t with t = 2*(q.xyz×v);
// the inverse uses the conjugate, i.e. minus the q.w*t term.
export function worldToBody(v, q){
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x - q.w * tx + (q.y * tz - q.z * ty),
    y: v.y - q.w * ty + (q.z * tx - q.x * tz),
    z: v.z - q.w * tz + (q.x * ty - q.y * tx),
  };
}

// Box-approximation moment of inertia for a car-sized body.
// Axes match the game: x = width (right), y = up, z = length (front = -Z).
export function boxInertia(massKg, lenM, widM, heightM = 0.68){
  const k = massKg / 12;
  return {
    x: k * (heightM * heightM + lenM * lenM),
    y: k * (widM * widM + lenM * lenM),
    z: k * (widM * widM + heightM * heightM),
  };
}

// Total kinetic energy: ½m|v|² + ½Σ Iᵢωᵢ² (ω rotated into the body frame).
export function kineticEnergy(body){
  const v = body.velocity;
  const w = worldToBody(body.angVel, body.quat);
  const I = body.inertia;
  return 0.5 * body.massKg * (v.x * v.x + v.y * v.y + v.z * v.z)
       + 0.5 * (I.x * w.x * w.x + I.y * w.y * w.y + I.z * w.z * w.z);
}

// Effective inverse-mass term for one body struck at r along unit normal n:
//   (r × n)ᵀ · I⁻¹ · (r × n),  evaluated component-wise in the body frame.
// Centred hits (r parallel to n) contribute 0; corner hits contribute most.
function effectiveInverseMass(r, n, quat, inertia){
  const t = { x: r.y * n.z - r.z * n.y, y: r.z * n.x - r.x * n.z, z: r.x * n.y - r.y * n.x };
  const tb = worldToBody(t, quat);
  return tb.x * tb.x / inertia.x + tb.y * tb.y / inertia.y + tb.z * tb.z / inertia.z;
}

// Kudlich–Slibar NORMAL impulse prediction for a single contact.
// Convention: `normal` is a unit vector pointing from body A toward body B.
// Closing speed = ((vA(P) − vB(P)) · normal); positive means approaching.
// Impulse on B is +J·normal, on A is −J·normal, with J = (1+e)·closing/Dn.
// bodyB = null models a static wall (infinite mass, no rotational term).
export function predictNormalImpulse(bodyA, bodyB, rA, rB, normal, restitution = 0.1){
  const zero = { x: 0, y: 0, z: 0 };
  const vA = pointVelocity(bodyA.velocity, bodyA.angVel, rA);
  const vB = bodyB ? pointVelocity(bodyB.velocity, bodyB.angVel, rB) : zero;
  const closing = (vA.x - vB.x) * normal.x + (vA.y - vB.y) * normal.y + (vA.z - vB.z) * normal.z;
  let inverseMass = 1 / bodyA.massKg + effectiveInverseMass(rA, normal, bodyA.quat, bodyA.inertia);
  if (bodyB) inverseMass += 1 / bodyB.massKg + effectiveInverseMass(rB, normal, bodyB.quat, bodyB.inertia);
  if (!(closing > 0)) {
    return { closingSpeed: closing, inverseMass, impulseN: 0, deltaV: { a: { ...zero }, b: bodyB ? { ...zero } : null } };
  }
  const impulseN = (1 + restitution) * closing / inverseMass;
  const ja = -impulseN / bodyA.massKg, jb = bodyB ? impulseN / bodyB.massKg : 0;
  return {
    closingSpeed: closing,
    inverseMass,
    impulseN,
    deltaV: {
      a: { x: ja * normal.x, y: ja * normal.y, z: ja * normal.z },
      b: bodyB ? { x: jb * normal.x, y: jb * normal.y, z: jb * normal.z } : null,
    },
  };
}
