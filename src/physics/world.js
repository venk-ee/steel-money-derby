import * as CANNON from 'cannon-es';
import { ARENA, RAMP } from '../core/parts.js';
import { S } from '../core/state.js';
import { initCollisionCapture } from './collisionCapture.js';
// Builds the cannon-es world: ground, walls, ramp, and contact materials.
export function createWorld(){
  S.world=new CANNON.World();
  S.world.gravity.set(0,-9.82,0);
  S.world.broadphase=new CANNON.SAPBroadphase(S.world);
  S.world.allowSleep=true;
  S.world.solver.iterations=12;
  S.world.defaultContactMaterial.friction=.25;
  S.world.defaultContactMaterial.restitution=.12;
  S.phys.ground=new CANNON.Material('ground');
  S.phys.chassis=new CANNON.Material('chassis');
  S.phys.wall=new CANNON.Material('wall');
  S.world.addContactMaterial(new CANNON.ContactMaterial(S.phys.ground,S.phys.chassis,{friction:.45,restitution:.12,contactEquationStiffness:1e6}));
  S.world.addContactMaterial(new CANNON.ContactMaterial(S.phys.chassis,S.phys.chassis,{friction:.08,restitution:.3,contactEquationStiffness:1e6}));
  S.world.addContactMaterial(new CANNON.ContactMaterial(S.phys.wall,S.phys.chassis,{friction:.15,restitution:.4,contactEquationStiffness:1e6}));
  S.world.defaultContactMaterial.contactEquationStiffness=1e6;

  const ground=new CANNON.Body({mass:0,material:S.phys.ground});
  ground.addShape(new CANNON.Plane());
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1,0,0),-Math.PI/2);
  S.world.addBody(ground);

  function wallBox(w,h,d,x,y,z){
    const b=new CANNON.Body({mass:0,material:S.phys.wall});
    b.addShape(new CANNON.Box(new CANNON.Vec3(w/2,h/2,d/2)));
    b.position.set(x,y,z); S.world.addBody(b); return b;
  }
  // Inner faces at ±hw/±hd, matching the visible barriers.
  wallBox(ARENA.hw*2+4,3,2,0,1.5,-ARENA.hd-1);
  wallBox(ARENA.hw*2+4,3,2,0,1.5,ARENA.hd+1);
  wallBox(2,3,ARENA.hd*2+4,-ARENA.hw-1,1.5,0);
  wallBox(2,3,ARENA.hd*2+4,ARENA.hw+1,1.5,0);
  const ramp=new CANNON.Body({mass:0,material:S.phys.wall});
  ramp.addShape(new CANNON.Box(new CANNON.Vec3(...RAMP.half)));
  ramp.position.set(...RAMP.pos);
  ramp.quaternion.setFromAxisAngle(new CANNON.Vec3(0,0,1),RAMP.angle);
  S.world.addBody(ramp);
  initCollisionCapture(); // Debug capture; no-op unless ?debug
}

export function yawForDir(dx,dz){ return Math.atan2(-dx,-dz); } // car front = -Z
