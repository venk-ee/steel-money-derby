import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { clamp, lerp, rand } from '../core/utils';
import { S } from '../core/state';
import { computeStats } from '../core/stats';
import { buildCarMesh, updateAxles } from '../three/carMesh';
import { softCircleTex } from '../three/textures';
import { handleCollision } from './damage';
import type { CollideEventLike } from './damage';
import { yawForDir } from './world';
import { ARENA } from '../core/parts';
import type { Car, CarConfig, Personality } from '../core/types';
function makeSmokeSprite(color: THREE.ColorRepresentation): THREE.Sprite{
  const m=new THREE.SpriteMaterial({map:softCircleTex,color,transparent:true,opacity:0,depthWrite:false});
  const sp=new THREE.Sprite(m); sp.scale.set(1,1,1); return sp;
}
export function createPhysicsCar(c: CarConfig,isPlayer: boolean,spawn: {x:number,z:number},yaw: number,personality?: Personality): Car{
  const stats=computeStats(c);
  const built=buildCarMesh(c);
  const car={id:++S.carIdSeq,cfg:c,stats,build:built,group:built.group,wheels:built.wheels,
    isPlayer,name:c.name||'DRIVER',personality:personality||'aggressor',
    damage:0,panelDamage:null,engineCond:100,tires:[100,100,100,100],alive:true,points:0,kos:0,
    lastAttacker:null,lastHitAt:0,lastHitZone:null,lastImpactPoint:null,lastImpactNormal:null,lastImpactMag:null,boost:isPlayer?55:rand(25,80),crumpleSide:1,
    _detached:null,_feelPitch:0,_feelRoll:0,_prevVel:null,_feelT:0,
    stuckT:0,reverseT:0,aiTimer:rand(0,1),aiTarget:null,fwdSpeed:0,
    smokeT:0,dustAcc:0,dead:false,deadAt:0,flashT:0,speedMph:0} as Car;
  built.wheels.forEach(w=>{ built.group.remove(w); S.carRoot!.add(w); });
  S.carRoot!.add(built.group);

  const body=new CANNON.Body({mass:stats.physicsMass,material:S.phys.chassis!,
    linearDamping:.06,angularDamping:.3,allowSleep:false});
  body.addShape(new CANNON.Box(new CANNON.Vec3(built.dims.wid/2,.34,built.dims.len/2)));
  // Lower front/rear boxes (bottom flush with main box at -.34): extra low contact
  // manifolds bias car-car contact points low, resisting nose-up climb onto decks.
  body.addShape(new CANNON.Box(new CANNON.Vec3(built.dims.wid/2,.16,built.dims.len*.16)),new CANNON.Vec3(0,-.18,-built.dims.len*.34));
  body.addShape(new CANNON.Box(new CANNON.Vec3(built.dims.wid/2,.16,built.dims.len*.16)),new CANNON.Vec3(0,-.18,built.dims.len*.34));
  // Cabin collider over the roof slab (carMesh PROFILES roofF/roofR footprint, top at the
  // visual roof height .44+cabH*.92+.035): without it a dropped car stands flush on the
  // invisible main-box top, wheels sinking through the cabin mesh (roof stacking).
  const cabRoof: Record<string,[number,number]>={muscle:[.43,.49],sedan:[-.14,.44],wagon:[.725,1.275],pickup:[-.26,.53],compact:[.24,.58]};
  const cab= cabRoof[c.body]||cabRoof.muscle!;
  const cabTop=.44+built.dims.cabH*.92+.035;
  body.addShape(new CANNON.Box(new CANNON.Vec3(built.dims.wid*.38,(cabTop-.29)/2,cab[1])),new CANNON.Vec3(0,(cabTop+.29)/2,cab[0]));
  body.position.set(spawn.x,1.35,spawn.z);
  body.quaternion.setFromAxisAngle(new CANNON.Vec3(0,1,0),yaw);
  (body as unknown as { userData: { car: Car } }).userData={car};
  car.body=body;

  const vehicle=new CANNON.RaycastVehicle({chassisBody:body,indexForwardAxis:2,indexRightAxis:0,indexUpAxis:1});
  const wb=built.dims;
  const baseOpts={
    radius:stats.radius, directionLocal:new CANNON.Vec3(0,-1,0),
    suspensionStiffness:34, suspensionRestLength:.34,
    frictionSlip:stats.friction, dampingRelaxation:2.3, dampingCompression:4.4,
    maxSuspensionForce:100000, rollInfluence:.06,
    axleLocal:new CANNON.Vec3(1,0,0),
    maxSuspensionTravel:.34, customSlidingRotationalSpeed:-30, useCustomSlidingRotationalSpeed:true,
  };
  const spots=[[-1,-1],[1,-1],[-1,1],[1,1]]; // FL FR RL RR (front = -Z)
  spots.forEach(([sx,sz])=>{
    const o={...baseOpts,chassisConnectionPointLocal:new CANNON.Vec3(sx*(wb.track/2-.05),-.05,sz*wb.wheelbase/2)};
    vehicle.addWheel(o);
  });
  vehicle.addToWorld(S.world!);
  car.vehicle=vehicle;

  car.smoke=makeSmokeSprite(0x6a6a72); car.smoke.position.set(0,.62,-built.dims.len*.3); built.group.add(car.smoke);
  car.fire=makeSmokeSprite(0xff7a18); car.fire.material.blending=THREE.AdditiveBlending;
  car.fire.position.set(0,.66,-built.dims.len*.3); built.group.add(car.fire);

  body.addEventListener('collide',(e: CollideEventLike)=>handleCollision(car,e));
  return car;
}

export function frontVector(car: Car,out: THREE.Vector3): THREE.Vector3{
  out.set(0,0,-1).applyQuaternion(car.group.quaternion);
  return out;
}
const _fv=new THREE.Vector3();
const _mudForce=new CANNON.Vec3();
const _mudCenter=new CANNON.Vec3(0,0,0);

export function resetCarUpright(car: Car): void{
  const f=frontVector(car,new THREE.Vector3()); f.y=0;
  let yaw: number;
  if(f.lengthSq()>.01){ f.normalize(); yaw=yawForDir(f.x,f.z); }
  else yaw=car.group.rotation.y||0; // nose-pointing straight up/down: keep current heading
  car.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0,1,0),yaw);
  car.body.position.x=clamp(car.body.position.x,-(ARENA.hw-2),ARENA.hw-2); // keep uprighted cars inside the ring (R key / AI recovery safe too)
  car.body.position.z=clamp(car.body.position.z,-(ARENA.hd-2),ARENA.hd-2);
  car.body.position.y=Math.max(1.7,car.body.position.y+.4);
  car.body.velocity.set(car.body.velocity.x*.25,0,car.body.velocity.z*.25);
  car.body.angularVelocity.set(0,0,0);
  car.stuckT=0; car.reverseT=0;
}

export function applyDrive(car: Car,throttle: number,steer: number,brake: boolean,handbrake: boolean,boosting: boolean): void{
  const v=car.vehicle, pd=car.panelDamage; // null until first hit (damage.ts builds panels lazily)
  frontVector(car,_fv);
  const fwdSpeed=car.body.velocity.x*_fv.x+car.body.velocity.y*_fv.y+car.body.velocity.z*_fv.z;
  car.fwdSpeed=fwdSpeed;
  const powerMul=car.alive? lerp(.25,1,car.engineCond/100):0;
  let force=0;
  if(throttle!==0&&car.alive){
    const top=car.stats.topSpeedMS*(0.55+powerMul*.45);
    let taper=1;
    if(throttle>0&&fwdSpeed>top) taper=clamp(1-(fwdSpeed-top)/4,0,1); // narrower taper: was /7, measured top speed overshot nominal by ~5 m/s
    if(throttle<0&&fwdSpeed<-9) taper=clamp(1-(-fwdSpeed-9)/4,0,1);
    force=car.stats.engineForce*throttle*powerMul*taper*(boosting?1.65:1)*((pd&&pd.doorL>60)?.9:1); // caved-in driver door: shaken driver, weaker throttle
    // Launch wheelspin measured from settled standstill, full throttle (default muscle/RWD/knobby):
    // driven surface speed was 2.18x fwdSpeed at 0.10 s and 1.29x at 0.25 s (1.13x at 0.50 s, never
    // cannon-sliding on knobbies, but lower-grip builds cross the sliding threshold where cannon pins
    // visual rotation to -30 rad/s). Ramp positive force in with road speed like a clutch: 35% at a
    // standstill, full force by 2.5 m/s. Airborne drop test measured a fixed 12.9 m/s surface speed
    // at 11.6 m/s vehicle speed (1.11x, not egregious), so no airborne force cut is applied.
    if(throttle>0) force*=clamp(Math.abs(fwdSpeed)/2.5,0.35,1);
  }
  for(let i=0;i<4;i++) v.applyEngineForce(0,i);
  if(car.alive) car.stats.driven.forEach(i=>v.applyEngineForce(force,i));
  // mud drag: grounded cars bleed speed, stronger feel of heavy ground
  if(v.numWheelsOnGround>0){
    const vel=car.body.velocity, mass=car.body.mass;
    if(Number.isFinite(vel.x)&&Number.isFinite(vel.z)&&Number.isFinite(mass)&&mass>0){
      _mudForce.set(-vel.x*mass*.10,0,-vel.z*mass*.10);
      car.body.applyForce(_mudForce,_mudCenter);
    }
  }
  // steering, less lock at speed; bent tires pull the car
  let maxSteer=lerp(.62,.12,clamp(Math.abs(fwdSpeed)/26,0,1)); // was .17 high-speed end: measured turn radius 9.5m at ~17 m/s (target ~10-18m), calmer at speed
  if((pd&&pd.nose>55)||(car.lastHitZone==='front'&&car.damage>55)) maxSteer*=.8;
  let steerBias=0;
  const tirePull=((car.tires[0]+car.tires[2])-(car.tires[1]+car.tires[3]))/200;
  const panelPull=pd?(((pd.wheelFL||0)-(pd.wheelFR||0))/100):0; // +ve = left front wheel panel worse
  if(Math.min(...car.tires)<35||(pd&&(pd.wheelFL>40||pd.wheelFR>40))) steerBias=clamp(-(tirePull+panelPull*.5)*.35,-.16,.16);
  const steerVal=clamp(steer*maxSteer+steerBias*maxSteer,-maxSteer,maxSteer);
  v.setSteeringValue(steerVal,0); v.setSteeringValue(steerVal,1);
  v.setSteeringValue(0,2); v.setSteeringValue(0,3);
  // Coast on lift-off: light speed-scaled idle brake, firm park brake only near standstill.
  const idleBrake = throttle===0 ? (Math.abs(fwdSpeed)<0.8 ? 3 : clamp(Math.abs(fwdSpeed)*.12,0,1.5)) : 0;
  // Measured 15->5 m/s decel: mechanical 4.5 all wheels ~7.7 m/s^2; handbrake rear-only 7.5 ~6.6 (fronts free, tail slides).
  const brakeF=brake?4.5:idleBrake;
  const handRearBrake=7.5;
  for(let i=0;i<4;i++) v.setBrake(handbrake?(i<2?0:handRearBrake):brakeF,i);
  // handbrake: rear frictionSlip fixed at 1.15 (front keeps stats friction), so the rear breaks loose
  // Low-speed launch grip (+25% frictionSlip below 5 m/s, all wheels incl. the front helper):
  // raises the impulse ceiling for sliding/breakaway during the torque-ramp phase above.
  const launchGrip=Math.abs(fwdSpeed)<5?1.25:1;
  let slip=handbrake?1.15:car.stats.friction*(Math.min(...car.tires)<25?.62:1);
  if((pd&&pd.rear>45)||(car.lastHitZone==='rear'&&car.damage>45)) slip*=.85;
  slip*=launchGrip;
  v.wheelInfos[2].frictionSlip=slip; v.wheelInfos[3].frictionSlip=slip;
  v.wheelInfos[0].frictionSlip=statsFrictionFront(car)*launchGrip;
  v.wheelInfos[1].frictionSlip=statsFrictionFront(car)*launchGrip;
}
function statsFrictionFront(car: Car): number{ return car.stats.friction*(Math.min(car.tires[0],car.tires[1])<25?.62:1); }

export function syncCarMesh(car: Car): void{
  // OOB guard: a car launched clean over a wall (ramp flight) would otherwise tumble
  // forever on the infinite ground plane outside. Threshold sits 1.5 m beyond the wall
  // face, past anything normal wall contact can reach (the centre stops well inside it).
  if(Math.abs(car.body.position.x)>ARENA.hw+1.5||Math.abs(car.body.position.z)>ARENA.hd+1.5){
    car.body.position.x=clamp(car.body.position.x,-(ARENA.hw-2),ARENA.hw-2);
    car.body.position.z=clamp(car.body.position.z,-(ARENA.hd-2),ARENA.hd-2);
    resetCarUpright(car);
    car.body.interpolatedPosition.set(car.body.position.x,car.body.position.y,car.body.position.z);
  }
  car.group.position.copy(car.body.interpolatedPosition as unknown as THREE.Vector3);
  car.group.quaternion.copy(car.body.interpolatedQuaternion as unknown as THREE.Quaternion);
  for(let i=0;i<4;i++){
    car.vehicle.updateWheelTransform(i);
    const wt = car.vehicle.wheelInfos[i].worldTransform;
    car.wheels[i].position.copy(wt.position as unknown as THREE.Vector3);
    car.wheels[i].quaternion.copy(wt.quaternion as unknown as THREE.Quaternion);
  }
  updateAxles(car);
  // Body feel: subtle pitch/roll from longitudinal/lateral acceleration (velocity
  // delta vs last frame, split along the car's heading). Targets are clamped
  // (pitch +/-0.035 rad, roll +/-0.045 rad) and smoothed; applied to bodyG here
  // only — applyDamageVisual owns bodyG.position.y (the damage drop), no conflict.
  const now=performance.now();
  const dt=car._feelT?clamp((now-car._feelT)/1000,1/240,.1):1/60;
  car._feelT=now;
  const v=car.body.velocity;
  if(!car._prevVel) car._prevVel={x:v.x,z:v.z};
  const ax=(v.x-car._prevVel.x)/dt, az=(v.z-car._prevVel.z)/dt;
  car._prevVel.x=v.x; car._prevVel.z=v.z;
  frontVector(car,_fv);
  const fl=Math.hypot(_fv.x,_fv.z)||1, fx=_fv.x/fl, fz=_fv.z/fl;
  const accelLong=ax*fx+az*fz;
  const accelLat=ax*(-fz)+az*fx; // right = forward x up, XZ components
  const k=clamp(dt*8,0,1); // smoothing factor (~120 ms time constant)
  car._feelPitch=lerp(car._feelPitch||0,clamp(accelLong*0.004,-0.035,0.035),k);
  car._feelRoll=lerp(car._feelRoll||0,clamp(accelLat*0.005,-0.045,0.045),k);
  car.build.bodyG.rotation.x=car._feelPitch;
  car.build.bodyG.rotation.z=car._feelRoll;
}
