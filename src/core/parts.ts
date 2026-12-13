import type { BodyId, BodyPart, BumperPart, CageId, CagePart, DriveId, DrivePart, EngineId, EnginePart, FrontBumperId, Personality, RearBumperId, TireId, TirePart } from './types';
import { rand, seededRand } from './utils';
export const BODIES: Record<BodyId, BodyPart> = {
  muscle:{label:'Muscle Coupe',desc:'Short nose, big attitude. Hardnose hitter.',len:4.7,width:1.95,mass:1420,nose:9,handling:.82,cost:0,cabPos:.32,cabLen:.34,cabH:.50},
  sedan: {label:'70s Sedan',desc:'Land yacht. Heavy and stubborn.',len:5.05,width:2.0,mass:1750,nose:7,handling:.6,cost:0,cabPos:.1,cabLen:.4,cabH:.56},
  wagon: {label:'Station Wagon',desc:'Long roof, tons of car to bend.',len:5.15,width:2.0,mass:1880,nose:6,handling:.55,cost:300,cabPos:.55,cabLen:.58,cabH:.6},
  pickup:{label:'Pickup Truck',desc:'Bed out back. Rear hits for days.',len:5.0,width:2.0,mass:1820,nose:8,handling:.62,cost:300,cabPos:-.28,cabLen:.3,cabH:.64},
  compact:{label:'Compact Hatch',desc:'Light, zippy, folds like paper.',len:4.15,width:1.78,mass:1120,nose:5,handling:1.0,cost:150,cabPos:.15,cabLen:.42,cabH:.52},
};
export const ENGINES: Record<EngineId, EnginePart> = {
  six:  {label:'Slant Six',desc:'Reliable little six. +cooling',hp:145,force:.72,top:.62,mass:-60,cost:0,torque:'LOW'},
  v8:   {label:'Small V8',desc:'The derby standard. Balanced.',hp:325,force:1.08,top:.9,mass:20,cost:0,torque:'STRONG'},
  big:  {label:'Big Block V8',desc:'500hp of pure violence.',hp:495,force:1.42,top:1.05,mass:130,cost:450,torque:'BRUTAL'},
  diesel:{label:'Cummins Diesel',desc:'Tractor torque, slow revs.',hp:275,force:1.28,top:.68,mass:170,cost:450,torque:'HUGE'},
};
export const DRIVES: Record<DriveId, DrivePart> = {
  rwd:{label:'RWD — Locked Diff',desc:'Classic. Reverse-ram king.',cost:0,driven:[2,3],grip:.95,accel:1.0},
  fwd:{label:'FWD',desc:'Pulls straight, pushes weird.',cost:150,driven:[0,1],grip:.9,accel:.92},
  awd:{label:'AWD',desc:'All wheels shoving. Heavy.',cost:450,driven:[0,1,2,3],grip:1.18,accel:1.12,mass:90},
};
export const BUMPERS_F: Record<FrontBumperId, BumperPart> = {
  stock:{label:'Stock Chrome',desc:'Bends on first kiss.',cost:0,armor:4,dmg:.8,mass:0},
  steel:{label:'Steel Channel',desc:'Real derby bumper.',cost:0,armor:11,dmg:1.1,mass:35},
  push: {label:'Push Bar',desc:'Center spike. Nose hits hurt.',cost:300,armor:16,dmg:1.35,mass:55},
  plow: {label:'Snow Plow',desc:'A wall on your nose.',cost:450,armor:22,dmg:1.3,mass:95},
};
export const BUMPERS_R: Record<RearBumperId, BumperPart> = {
  stock:{label:'Stock Chrome',desc:'Sacrificial.',cost:0,armor:4,dmg:.9,mass:0},
  steel:{label:'Steel Channel',desc:'For those reverse hits.',cost:0,armor:11,dmg:1.15,mass:35},
  heavy:{label:'Railroad Tie',desc:'A beam. That is the bumper.',cost:300,armor:18,dmg:1.4,mass:80},
};
export const CAGES: Record<CageId, CagePart> = {
  none:{label:'No Cage',desc:'Hope is not armor.',cost:0,armor:0,mass:0,prot:1},
  basic:{label:'Bolt-in Cage',desc:'Roof bars + door bars.',cost:0,armor:9,mass:40,prot:.88},
  pro:{label:'Pro Cage + Tank Guard',desc:'Full boat-side. Spikes.',cost:300,armor:18,mass:85,prot:.72},
};
export const TIRES: Record<TireId, TirePart> = {
  slick:{label:'Slick Rubber',desc:'Grip on dirt is… low.',cost:0,radius:.37,width:.30,friction:4.2,dur:.8,},
  knobby:{label:'Knobby Mudders',desc:'Churns the mud. Tough.',cost:0,radius:.43,width:.34,friction:7.2,dur:1.1},
  wide:{label:'Wide Rear Slicks',desc:'Launch grip, fragile.',cost:300,radius:.40,width:.44,friction:6.2,dur:.65},
};
export const PAINTS: string[] = ['#2563eb','#dc2626','#16a34a','#eab308','#9333ea','#ec4899','#f8fafc','#111827','#ea580c','#0d9488','#7c2d12','#475569'];
export const ACCENTS: string[] = ['#f97316','#facc15','#111827','#f8fafc','#dc2626','#22d3ee'];
export const AI_NAMES: string[] = ['MAD MAXINE','BIG RED','DUSTER DAVE','GRANNY APRIL','TRAVIS','SISTER WRECK','OL\u2019 YELLER','THE UNDERTAKER','COPPERHEAD','WRECKIN\u2019 RALPH','MUDDY MULE','T-BONE TONY'];
export const AI_PERSONALITIES: Personality[] = ['aggressor','hunter','bully','survivor'];

export const ARENA: { hw: number; hd: number } = { hw:50, hd:35 };
// Flush west (low) edge: posY = sin(angle)*half[0] = sin(.26)*3.6 ≈ 0.93, so the low edge sits at y≈0 instead of buried; high (east) edge ≈ 0.93+0.93 ≈ 1.85.
export const RAMP: { pos: number[]; angle: number; half: number[] } = { pos:[39,0.93,0], angle:.26, half:[3.6,.12,2.7] };

// Arena mud-pile placements shared by the visuals (arenaScene) and the physics
// colliders (world.ts) so the two can't drift apart. Sizes (r/scaleY) are fixed
// per pile at build (visual geometry is baked from them); positions are re-rolled
// per derby by rollPileSpots(). Tire spots likewise re-roll per derby via
// rollTireSpots() (initial values are the old fixed corner/north-centre list).
export const PILE_SPOTS: { x: number; z: number; r: number; scaleY: number }[] = (()=>{
  const rng=seededRand(31337);
  return Array.from({length:7},()=>{
    const r=1+rng()*1.2, scaleY=.45+rng()*.15;
    const x=-ARENA.hw+5+rng()*(ARENA.hw*2-10), z=-ARENA.hd+4+rng()*(ARENA.hd*2-8);
    return {x,z,r,scaleY};
  });
})();
// Re-rolls pile positions for a new derby. A pile centre must clear every spawn
// by its physics radius (r*1.3, world.ts) + 5 m (car half-length + margin), so a
// pile never sits under a car at the start; it also avoids the ramp footprint
// and (first pass) other piles. Draws only from the rand()/Math.random stream,
// so seeded episodes reproduce the same layout.
export function rollPileSpots(spawns: readonly { x: number; z: number }[]): void {
  const placed: { x: number; z: number }[] = [];
  for (const spot of PILE_SPOTS) {
    const clear = spot.r*1.3 + 5;
    const candidate = (): { x: number; z: number } => ({
      x: rand(-ARENA.hw+2+spot.r, ARENA.hw-2-spot.r),
      z: rand(-ARENA.hd+2+spot.r, ARENA.hd-2-spot.r),
    });
    const ok = (c: { x: number; z: number }, separate: boolean): boolean =>
      spawns.every((s) => Math.hypot(c.x-s.x, c.z-s.z) > clear) &&
      !(Math.abs(c.x-RAMP.pos[0]!) < 3.6+spot.r+1 && Math.abs(c.z-RAMP.pos[2]!) < 2.7+spot.r+1) &&
      (!separate || placed.every((p) => Math.hypot(c.x-p.x, c.z-p.z) > 7));
    let pick: { x: number; z: number } | null = null;
    let last = { x: spot.x, z: spot.z };
    for (let a = 0; a < 60 && !pick; a++) { last = candidate(); if (ok(last, true)) pick = last; }
    for (let a = 0; a < 60 && !pick; a++) { last = candidate(); if (ok(last, false)) pick = last; }
    pick ??= last;
    spot.x = pick.x; spot.z = pick.z;
    placed.push(pick);
  }
}
export const TIRE_SPOTS: { x: number; z: number }[] = [
  {x:-ARENA.hw+2.5,z:-ARENA.hd+2.5},
  {x:ARENA.hw-2.5,z:-ARENA.hd+2.5},
  {x:-ARENA.hw+2.5,z:ARENA.hd-2.5},
  {x:ARENA.hw-2.5,z:ARENA.hd-2.5},
  {x:0,z:-ARENA.hd+2.5},
];
// Re-rolls tire-stack positions for a new derby (call after rollPileSpots, so
// stacks also avoid the piles). Same spawn-clearance rule as piles, sized for a
// stack: centre > 6 m from every spawn (stack radius .55 + car half-length +
// margin), clear of the ramp footprint and, first pass, other stacks. Draws
// only from the rand() stream, so seeded episodes reproduce the same layout.
export function rollTireSpots(spawns: readonly { x: number; z: number }[]): void {
  const placed: { x: number; z: number }[] = [];
  for (const spot of TIRE_SPOTS) {
    const candidate = (): { x: number; z: number } => ({
      x: rand(-ARENA.hw+3, ARENA.hw-3),
      z: rand(-ARENA.hd+3, ARENA.hd-3),
    });
    const ok = (c: { x: number; z: number }, separate: boolean): boolean =>
      spawns.every((s) => Math.hypot(c.x-s.x, c.z-s.z) > 6) &&
      PILE_SPOTS.every((p) => Math.hypot(c.x-p.x, c.z-p.z) > p.r*1.3+2) &&
      !(Math.abs(c.x-RAMP.pos[0]!) < 3.6+2 && Math.abs(c.z-RAMP.pos[2]!) < 2.7+2) &&
      (!separate || placed.every((p) => Math.hypot(c.x-p.x, c.z-p.z) > 9));
    let pick: { x: number; z: number } | null = null;
    let last = { x: spot.x, z: spot.z };
    for (let a = 0; a < 60 && !pick; a++) { last = candidate(); if (ok(last, true)) pick = last; }
    for (let a = 0; a < 60 && !pick; a++) { last = candidate(); if (ok(last, false)) pick = last; }
    pick ??= last;
    spot.x = pick.x; spot.z = pick.z;
    placed.push(pick);
  }
}
