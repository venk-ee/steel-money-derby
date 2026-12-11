import * as CANNON from 'cannon-es';
import { ARENA, RAMP } from '../core/parts';
import { S } from '../core/state';
import { initCollisionCapture } from './collisionCapture';
// Builds the cannon-es world: ground, walls, ramp, and contact materials.
export function createWorld(): void{
  const world=new CANNON.World();
  S.world=world;
  world.gravity.set(0,-9.82,0);
  world.broadphase=new CANNON.SAPBroadphase(world);
  world.allowSleep=true;
  (world.solver as CANNON.GSSolver).iterations=12;
  world.defaultContactMaterial.friction=.25;
  world.defaultContactMaterial.restitution=.12;
  const groundMaterial=new CANNON.Material('ground'); S.phys.ground=groundMaterial;
  const chassisMaterial=new CANNON.Material('chassis'); S.phys.chassis=chassisMaterial;
  const wallMaterial=new CANNON.Material('wall'); S.phys.wall=wallMaterial;
  // Mud grips and absorbs: high friction, almost no bounce.
  world.addContactMaterial(new CANNON.ContactMaterial(groundMaterial,chassisMaterial,{friction:.9,restitution:.03,contactEquationStiffness:1e6}));
  // Low restitution: metal crumples, it does not ping-pong. Measured effective at .3/.4 settings was ~.35 car-car / ~.40 wall.
  // Wall set value needs headroom: at 11.9 m/s approach, set .18 rebound ~0, .30 -> e~.10, .40 -> e~.19 (solver dead-zone below ~.2).
  world.addContactMaterial(new CANNON.ContactMaterial(chassisMaterial,chassisMaterial,{friction:.25,restitution:.12,contactEquationStiffness:1e6}));
  world.addContactMaterial(new CANNON.ContactMaterial(wallMaterial,chassisMaterial,{friction:.15,restitution:.32,contactEquationStiffness:1e6}));
  world.defaultContactMaterial.contactEquationStiffness=1e6;

  const ground=new CANNON.Body({mass:0,material:groundMaterial});
  ground.addShape(new CANNON.Plane());
  ground.quaternion.setFromAxisAngle(new CANNON.Vec3(1,0,0),-Math.PI/2);
  world.addBody(ground);

  function wallBox(w:number,h:number,d:number,x:number,y:number,z:number): CANNON.Body{
    const b=new CANNON.Body({mass:0,material:wallMaterial});
    b.addShape(new CANNON.Box(new CANNON.Vec3(w/2,h/2,d/2)));
    b.position.set(x,y,z); world.addBody(b); return b;
  }
  // Inner faces at ±hw/±hd, matching the visible barriers.
  wallBox(ARENA.hw*2+4,3,2,0,1.5,-ARENA.hd-1);
  wallBox(ARENA.hw*2+4,3,2,0,1.5,ARENA.hd+1);
  wallBox(2,3,ARENA.hd*2+4,-ARENA.hw-1,1.5,0);
  wallBox(2,3,ARENA.hd*2+4,ARENA.hw+1,1.5,0);
  const ramp=new CANNON.Body({mass:0,material:wallMaterial});
  ramp.addShape(new CANNON.Box(new CANNON.Vec3(RAMP.half[0]!,RAMP.half[1]!,RAMP.half[2]!)));
  ramp.position.set(RAMP.pos[0]!,RAMP.pos[1]!,RAMP.pos[2]!);
  ramp.quaternion.setFromAxisAngle(new CANNON.Vec3(0,0,1),RAMP.angle);
  world.addBody(ramp);
  initCollisionCapture(); // Debug capture; no-op unless ?debug
}

export function yawForDir(dx:number,dz:number): number{ return Math.atan2(-dx,-dz); } // car front = -Z
