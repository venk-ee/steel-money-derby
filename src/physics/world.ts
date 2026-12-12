import * as CANNON from 'cannon-es';
import { ARENA, RAMP, PILE_SPOTS, TIRE_SPOTS } from '../core/parts';
import { S } from '../core/state';
import { initCollisionCapture } from './collisionCapture';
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
  world.addContactMaterial(new CANNON.ContactMaterial(groundMaterial,chassisMaterial,{friction:.9,restitution:.03,contactEquationStiffness:1e6}));
  // Low restitution: metal crumples, it does not ping-pong. Measured effective at .3/.4 settings was ~.35 car-car / ~.40 wall.
  // Wall set value needs headroom: at 11.9 m/s approach, set .18 rebound ~0, .30 -> e~.10, .40 -> e~.19 (solver dead-zone below ~.2).
  world.addContactMaterial(new CANNON.ContactMaterial(chassisMaterial,chassisMaterial,{friction:.25,restitution:.12,contactEquationStiffness:1e6}));
  world.addContactMaterial(new CANNON.ContactMaterial(wallMaterial,chassisMaterial,{friction:.15,restitution:.32,contactEquationStiffness:1e6}));
  // Piles use their own mud contact, not the ground pair. Measured (in-game + isolated
  // cannon probe): a nose-first hit at 8 m/s dead-stops on the dome face under ground
  // friction — and on every tuned variant (friction .05–.9, slope 22–49°, contact
  // stiffness 3e4–1e6) velocity still vanished within ~7 steps. The killer is stiff
  // friction equations: they annihilate tangential velocity against the penetration-
  // bias normal impulse. Soft friction equations (1e4, vs 1e7 default) make the dirt
  // contact compliant — the nose plows in slightly and slides/pitches up the face
  // instead of walling. Normal stiffness stays firm (1e5) so resting sink is small.
  const pileMaterial=new CANNON.Material('pile');
  world.addContactMaterial(new CANNON.ContactMaterial(pileMaterial,chassisMaterial,{friction:.4,restitution:.05,contactEquationStiffness:1e5,frictionEquationStiffness:1e4}));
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
  // Inner faces at ±hw/±hd, matching the visible barriers. 9 m tall: a ramp
  // launch (apex metres high at 15+ m/s) is contained by physics, never by
  // a scripted teleport/clamp in syncCarMesh.
  wallBox(ARENA.hw*2+4,9,2,0,4.5,-ARENA.hd-1);
  wallBox(ARENA.hw*2+4,9,2,0,4.5,ARENA.hd+1);
  wallBox(2,9,ARENA.hd*2+4,-ARENA.hw-1,4.5,0);
  wallBox(2,9,ARENA.hd*2+4,ARENA.hw+1,4.5,0);
  const ramp=new CANNON.Body({mass:0,material:wallMaterial});
  ramp.addShape(new CANNON.Box(new CANNON.Vec3(RAMP.half[0]!,RAMP.half[1]!,RAMP.half[2]!)));
  ramp.position.set(RAMP.pos[0]!,RAMP.pos[1]!,RAMP.pos[2]!);
  ramp.quaternion.setFromAxisAngle(new CANNON.Vec3(0,0,1),RAMP.angle);
  world.addBody(ramp);
  // Arena props are solid statics sharing the visual placements in parts.ts, so
  // cars ride over mud piles and stop at tire stacks instead of clipping through.
  for(const p of PILE_SPOTS){
    // Sphere R=1.3r sunk so its crest sits at the visual mound top ≈ .05 + r·scaleY
    // (hash displacement averages ×1.0; footprint within ~0.1 m of the visual mound at
    // nose height). With the compliant pile contact above, a centre hit at 8 m/s rides
    // up and over cleanly (measured: +0.43 m body rise, settles to flat, no flip/sink);
    // under stiff friction equations the same shape dead-stop wedges (see pileMaterial).
    const radius=p.r*1.3, top=.05+p.r*p.scaleY;
    const b=new CANNON.Body({mass:0,material:pileMaterial});
    b.addShape(new CANNON.Sphere(radius));
    b.position.set(p.x,top-radius,p.z);
    world.addBody(b);
  }
  for(const t of TIRE_SPOTS){
    const b=new CANNON.Body({mass:0,material:groundMaterial});
    // cannon-es 0.20.0 Cylinder height runs along Y (vertices at y=±height/2): no rotation.
    b.addShape(new CANNON.Cylinder(.55,.55,1,12)); // ≈1.1 m wide × 1.0 m tall stack visual
    b.position.set(t.x,.5,t.z);
    world.addBody(b);
  }
  for(const z of [-2.4,2.4]){ // ramp support legs (arenaScene): thin steel posts at the high edge
    const b=new CANNON.Body({mass:0,material:wallMaterial});
    b.addShape(new CANNON.Box(new CANNON.Vec3(.09,1.05,.09)));
    b.position.set(RAMP.pos[0]!+3.2,1,z);
    world.addBody(b);
  }
  initCollisionCapture();
}

export function yawForDir(dx:number,dz:number): number{ return Math.atan2(-dx,-dz); } // car front = -Z
