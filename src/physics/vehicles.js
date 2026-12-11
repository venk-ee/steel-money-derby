import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { clamp, lerp, rand } from '../core/utils.js';
import { S } from '../core/state.js';
import { computeStats } from '../core/stats.js';
import { buildCarMesh, updateAxles } from '../three/carMesh.js';
import { softCircleTex } from '../three/textures.js';
import { handleCollision } from './damage.js';
import { yawForDir } from './world.js';
// Physics cars (cannon-es RaycastVehicle): creation, driving forces, and mesh sync.
function makeSmokeSprite(color){
  const m=new THREE.SpriteMaterial({map:softCircleTex,color,transparent:true,opacity:0,depthWrite:false});
  const sp=new THREE.Sprite(m); sp.scale.set(1,1,1); return sp;
}
export function createPhysicsCar(c,isPlayer,spawn,yaw,personality){
  const stats=computeStats(c);
  const built=buildCarMesh(c);
  const car={id:++S.carIdSeq,cfg:c,stats,build:built,group:built.group,wheels:built.wheels,
    isPlayer,name:c.name||'DRIVER',personality:personality||'aggressor',
    damage:0,panelDamage:null,engineCond:100,tires:[100,100,100,100],alive:true,points:0,kos:0,
    lastAttacker:null,lastHitAt:0,lastHitZone:null,lastImpactPoint:null,lastImpactNormal:null,lastImpactMag:null,lastImpactZone:null,boost:isPlayer?55:rand(25,80),crumpleSide:1,
    _detached:null,_feelPitch:0,_feelRoll:0,_prevVel:null,_feelT:0,
    stuckT:0,reverseT:0,aiTimer:rand(0,1),aiTarget:null,fwdSpeed:0,
    smokeT:0,dustAcc:0,dead:false,deadAt:0,flashT:0};
  built.wheels.forEach(w=>{ built.group.remove(w); S.carRoot.add(w); });
  S.carRoot.add(built.group);

  const body=new CANNON.Body({mass:stats.physicsMass,material:S.phys.chassis,
    linearDamping:.06,angularDamping:.3,allowSleep:false});
  body.addShape(new CANNON.Box(new CANNON.Vec3(built.dims.wid/2,.34,built.dims.len/2)));
  body.position.set(spawn.x,1.35,spawn.z);
  body.quaternion.setFromAxisAngle(new CANNON.Vec3(0,1,0),yaw);
  body.userData={car};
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
  vehicle.addToWorld(S.world);
  car.vehicle=vehicle;

  // smoke / fire sprites on the hood
  car.smoke=makeSmokeSprite(0x6a6a72); car.smoke.position.set(0,.62,-built.dims.len*.3); built.group.add(car.smoke);
  car.fire=makeSmokeSprite(0xff7a18); car.fire.material.blending=THREE.AdditiveBlending;
  car.fire.position.set(0,.66,-built.dims.len*.3); built.group.add(car.fire);

  body.addEventListener('collide',e=>handleCollision(car,e));
  return car;
}

export function frontVector(car,out){
  out.set(0,0,-1).applyQuaternion(car.group.quaternion);
  return out;
}
const _fv=new THREE.Vector3(), _lv=new THREE.Vector3(), _cp=new THREE.Vector3();

export function resetCarUpright(car){
  const f=frontVector(car,new THREE.Vector3()); f.y=0;
  let yaw;
  if(f.lengthSq()>.01){ f.normalize(); yaw=yawForDir(f.x,f.z); }
  else yaw=car.group.rotation.y||0; // nose-pointing straight up/down: keep current heading
  car.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0,1,0),yaw);
  car.body.position.y=Math.max(1.7,car.body.position.y+.4);
  car.body.velocity.set(car.body.velocity.x*.25,0,car.body.velocity.z*.25);
  car.body.angularVelocity.set(0,0,0);
  car.stuckT=0; car.reverseT=0;
}

export function applyDrive(car,throttle,steer,brake,handbrake,boosting){
  const v=car.vehicle, pd=car.panelDamage; // null until first hit (damage.js builds panels lazily)
  frontVector(car,_fv);
  const fwdSpeed=car.body.velocity.x*_fv.x+car.body.velocity.y*_fv.y+car.body.velocity.z*_fv.z;
  car.fwdSpeed=fwdSpeed;
  const powerMul=car.alive? lerp(.25,1,car.engineCond/100):0;
  let force=0;
  if(throttle!==0&&car.alive){
    const top=car.stats.topSpeedMS*(0.55+powerMul*.45);
    let taper=1;
    if(throttle>0&&fwdSpeed>top) taper=clamp(1-(fwdSpeed-top)/7,0,1);
    if(throttle<0&&fwdSpeed<-9) taper=clamp(1-(-fwdSpeed-9)/4,0,1);
    force=car.stats.engineForce*throttle*powerMul*taper*(boosting?1.65:1)*((pd&&pd.doorL>60)?.9:1); // caved-in driver door: shaken driver, weaker throttle
  }
  for(let i=0;i<4;i++) v.applyEngineForce(0,i);
  if(car.alive) car.stats.driven.forEach(i=>v.applyEngineForce(force,i));
  // steering, less lock at speed; bent tires pull the car
  let maxSteer=lerp(.62,.17,clamp(Math.abs(fwdSpeed)/26,0,1));
  if((pd&&pd.nose>55)||(car.lastHitZone==='front'&&car.damage>55)) maxSteer*=.8; // bent steering after heavy nose damage
  let steerBias=0;
  const tirePull=((car.tires[0]+car.tires[2])-(car.tires[1]+car.tires[3]))/200;
  const panelPull=pd?(((pd.wheelFL||0)-(pd.wheelFR||0))/100):0; // +ve = left front wheel panel worse
  if(Math.min(...car.tires)<35||(pd&&(pd.wheelFL>40||pd.wheelFR>40))) steerBias=clamp(-(tirePull+panelPull*.5)*.35,-.16,.16); // pull toward the damaged side
  const steerVal=clamp(steer*maxSteer+steerBias*maxSteer,-maxSteer,maxSteer);
  v.setSteeringValue(steerVal,0); v.setSteeringValue(steerVal,1);
  v.setSteeringValue(0,2); v.setSteeringValue(0,3);
  const brakeF=handbrake?420:(brake?300:(throttle===0?13:0));
  for(let i=0;i<4;i++) v.setBrake(brakeF,i);
  // handbrake: rear frictionSlip fixed at 1.15 (front keeps stats friction), so the rear breaks loose
  let slip=handbrake?1.15:car.stats.friction*(Math.min(...car.tires)<25?.62:1);
  if((pd&&pd.rear>45)||(car.lastHitZone==='rear'&&car.damage>45)) slip*=.85; // rear panel damage loosens the tail
  v.wheelInfos[2].frictionSlip=slip; v.wheelInfos[3].frictionSlip=slip;
  v.wheelInfos[0].frictionSlip=statsFrictionFront(car);
  v.wheelInfos[1].frictionSlip=statsFrictionFront(car);
}
function statsFrictionFront(car){ return car.stats.friction*(Math.min(car.tires[0],car.tires[1])<25?.62:1); }

export function syncCarMesh(car){
  car.group.position.copy(car.body.interpolatedPosition);
  car.group.quaternion.copy(car.body.interpolatedQuaternion);
  for(let i=0;i<4;i++){
    car.vehicle.updateWheelTransform(i);
    const wt = car.vehicle.wheelInfos[i].worldTransform;
    car.wheels[i].position.copy(wt.position);
    car.wheels[i].quaternion.copy(wt.quaternion);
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
  const ax=(v.x-car._prevVel.x)/dt, az=(v.z-car._prevVel.z)/dt; // m/s^2, world XZ
  car._prevVel.x=v.x; car._prevVel.z=v.z;
  frontVector(car,_fv);
  const fl=Math.hypot(_fv.x,_fv.z)||1, fx=_fv.x/fl, fz=_fv.z/fl; // heading (XZ unit)
  const accelLong=ax*fx+az*fz;
  const accelLat=ax*(-fz)+az*fx; // right = forward x up, XZ components
  const k=clamp(dt*8,0,1); // smoothing factor (~120 ms time constant)
  car._feelPitch=lerp(car._feelPitch||0,clamp(accelLong*0.004,-0.035,0.035),k);
  car._feelRoll=lerp(car._feelRoll||0,clamp(accelLat*0.005,-0.045,0.045),k);
  car.build.bodyG.rotation.x=car._feelPitch;
  car.build.bodyG.rotation.z=car._feelRoll;
}
