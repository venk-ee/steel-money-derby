import type { Group, Mesh, MeshPhysicalMaterial, Object3D, Sprite, Vector3 } from 'three';
import type * as CANNON from 'cannon-es';

// Shared domain types. The game mutates plain objects (cars, the global S,
// the save) from many modules, so these interfaces describe the shapes those
// modules already agree on; there is no separate runtime model.

export type BodyId = 'muscle' | 'sedan' | 'wagon' | 'pickup' | 'compact';
export type EngineId = 'six' | 'v8' | 'big' | 'diesel';
export type DriveId = 'rwd' | 'fwd' | 'awd';
export type FrontBumperId = 'stock' | 'steel' | 'push' | 'plow';
export type RearBumperId = 'stock' | 'steel' | 'heavy';
export type CageId = 'none' | 'basic' | 'pro';
export type TireId = 'slick' | 'knobby' | 'wide';

export type Personality = 'aggressor' | 'hunter' | 'bully' | 'survivor';
export type GameMode = 'garage' | 'countdown' | 'racing' | 'finished';
export type HitZone = 'front' | 'rear' | 'side';

export interface CarConfig {
  body: BodyId;
  engine: EngineId;
  drive: DriveId;
  front: FrontBumperId;
  rear: RearBumperId;
  cage: CageId;
  tires: TireId;
  color: string;
  accent: string;
  number: string;
  name: string;
  rust: number;
}

export interface SaveData {
  cfg: CarConfig;
  scrap: number;
  owned: Record<string, boolean>;
  lastDamage: number;
  best: number;
  opponents: number;
  sound: boolean;
}

// Parts-catalog entry shapes (src/core/parts.ts).
export interface BodyPart {
  label: string; desc: string; len: number; width: number; mass: number;
  nose: number; handling: number; cost: number;
  cabPos: number; cabLen: number; cabH: number;
}
export interface EnginePart {
  label: string; desc: string; hp: number; force: number; top: number;
  mass: number; cost: number; torque: string;
}
export interface DrivePart {
  label: string; desc: string; cost: number; driven: number[];
  grip: number; accel: number; mass?: number;
}
export interface BumperPart {
  label: string; desc: string; cost: number; armor: number; dmg: number; mass: number;
}
export interface CagePart {
  label: string; desc: string; cost: number; armor: number; mass: number; prot: number;
}
export interface TirePart {
  label: string; desc: string; cost: number; radius: number; width: number;
  friction: number; dur: number;
}

// Output of computeStats (src/core/stats.ts) for one config.
export interface CarStats {
  massKg: number; physicsMass: number; hp: number; torque: string;
  topSpeedMS: number; armor: number; handling: number; power: number;
  accel: number; speed: number; durability: number;
  driven: number[]; friction: number; nose: number; prot: number;
  frontDmg: number; rearDmg: number; engineForce: number;
  driveLabel: string; radius: number; tireDur: number;
}

// Per-panel damage shares, 0..100 each. Built lazily on a car's first
// qualifying hit (damage.ts), so panelDamage stays null until then.
export interface PanelDamage {
  nose: number; hood: number; fenderFL: number; fenderFR: number;
  doorL: number; doorR: number; roof: number; rear: number;
  wheelFL: number; wheelFR: number; wheelRL: number; wheelRR: number;
}

// Return value of buildCarMesh (src/three/carMesh.ts).
export interface BuiltDims {
  len: number; wid: number; wheelbase: number; track: number; radius: number; cabH: number;
}
export interface BuiltParts {
  hoodPivot: Object3D | null;
  trunkPivot: Object3D | null;
  doorL: Object3D | null;
  doorR: Object3D | null;
  roofSlab: Object3D | null;
  bumperF: Object3D | null;
  bumperR: Object3D | null;
  fenders: Record<string, Object3D>;
  lower: Mesh | null;
  deformables: Mesh[];
  glassMat: MeshPhysicalMaterial;
}
export interface BuiltCar {
  group: Group;
  bodyG: Group;
  wheels: Object3D[];
  axleF: Group;
  axleR: Group;
  diffF: Mesh | null;
  diffR: Mesh | null;
  driveshaft: Mesh | null;
  parts: BuiltParts;
  dims: BuiltDims;
}

// One derby car: physics body/vehicle plus the mutable race/damage/AI fields
// modules attach to it. Optional fields are lazy-init'd by their owning
// module on first use (ai.ts skill/escape fields, damage.ts debris cooldown).
export interface Car {
  id: number;
  cfg: CarConfig;
  stats: CarStats;
  build: BuiltCar;
  group: Group;
  wheels: Object3D[];
  body: CANNON.Body;
  vehicle: CANNON.RaycastVehicle;
  isPlayer: boolean;
  name: string;
  personality: Personality;
  damage: number;
  panelDamage: PanelDamage | null;
  engineCond: number;
  tires: number[];
  alive: boolean;
  points: number;
  kos: number;
  lastAttacker: Car | null;
  lastHitAt: number;
  lastHitZone: HitZone | null;
  lastImpactPoint: Vector3 | null;
  lastImpactNormal: Vector3 | null;
  lastImpactMag: number | null;
  boost: number;
  crumpleSide: number;
  _detached: Set<string> | null;
  _feelPitch: number;
  _feelRoll: number;
  _prevVel: { x: number; z: number } | null;
  _feelT: number;
  _debrisReadyAt?: number;
  _steerSm?: number;
  stuckT: number;
  reverseT: number;
  aiTimer: number;
  aiTarget: Car | null;
  fwdSpeed: number;
  smokeT: number;
  smoke: Sprite;
  fire: Sprite;
  dustAcc: number;
  dead: boolean;
  deadAt: number;
  flashT: number;
  speedMph: number;
  skill?: number;
  lowSpeedT?: number;
  escapeT?: number;
  escapeCd?: number;
  escapeLevel?: number;
  escapeSide?: number;
  lastDentDepth?: number;
  lastDentRadius?: number;
}

// The one mutable game-state object (src/core/state.ts).
export interface GameState {
  save: SaveData;
  cfg: CarConfig;
  mode: GameMode;
  debug: boolean;
  opponents: number;
  cars: Car[];
  playerCar: Car | null;
  world: CANNON.World | null;
  carRoot: Group | null;
  phys: {
    ground: CANNON.Material | null;
    chassis: CANNON.Material | null;
    wall: CANNON.Material | null;
  };
  hitCooldowns: Map<string, number>;
  carIdSeq: number;
  raceTime: number;
  raceTimer: number;
  shake: number;
  lastGear: string;
}
