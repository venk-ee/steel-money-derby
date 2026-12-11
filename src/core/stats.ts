import { clamp } from './utils';
import { BODIES, ENGINES, DRIVES, BUMPERS_F, BUMPERS_R, CAGES, TIRES } from './parts';
import type { CarConfig, CarStats } from './types';
// Turns a parts config into drive/physics/display stats.
export function computeStats(c: CarConfig): CarStats {
  const b=BODIES[c.body], e=ENGINES[c.engine], d=DRIVES[c.drive], bf=BUMPERS_F[c.front], br=BUMPERS_R[c.rear], cg=CAGES[c.cage], t=TIRES[c.tires];
  const massKg = Math.round(b.mass + e.mass + (d.mass||0) + bf.mass + br.mass + cg.mass);
  const physicsMass = massKg/10;
  const topSpeedMS = 17 + e.top*13;              // m/s
  const topMph = Math.round(topSpeedMS*2.237*b.handling**0.1);
  const armor = clamp(18 + b.nose*3 + bf.armor + br.armor*.7 + cg.armor, 5, 100);
  const handling = clamp(b.handling * d.grip * (t.friction/6) * 62, 8, 100);
  const power = clamp(e.hp/5.2, 8, 100);
  const accel = clamp(e.force * d.accel * (1450/massKg)**0.6 * 55, 8, 100);
  const speed = clamp(topMph/1.25, 8, 100);
  const durability = clamp(46 + (armor*.45) + cg.armor*.8 + t.dur*10 - (massKg>1900?6:0), 8, 100);
  return {
    massKg, physicsMass, hp:e.hp, torque:e.torque, topSpeedMS,
    armor:Math.round(armor), handling:Math.round(handling), power:Math.round(power),
    accel:Math.round(accel), speed:Math.round(speed), durability:Math.round(durability),
    driven:d.driven, friction:(t.friction * d.grip * (0.7+b.handling*0.4)),
    nose:b.nose, prot:cg.prot, frontDmg:bf.dmg, rearDmg:br.dmg,
    engineForce:(c.drive==='awd'?195:340) * e.force, driveLabel:d.label.split(' ')[0], // measured 0-10 m/s was 0.94s at 980 (target ~2.5-4.5s on mud); scaled down, AWD/RWD ratio kept
    radius:t.radius, tireDur:t.dur,
  };
}
export function weightClass(c: CarConfig, st: CarStats): [string, string] {
  const b=BODIES[c.body];
  if(st.massKg<1300) return ['COMPACT','featherweight brawler'];
  if(st.massKg<1650) return ['MID-SIZE','the sweet spot'];
  if(b===BODIES.pickup) return ['TRUCK','bed is out back — reverse hits for days'];
  return ['HEAVY IRON','a rolling building'];
}

