import * as THREE from 'three';
import { rand } from '../core/utils';
import { std } from './meshKit';
import { softCircleTex } from './textures';
export interface ParticleSystem {
  pts: THREE.Points;
  pos: Float32Array;
  vel: Float32Array;
  life: Float32Array;
  n: number;
  head: number;
  spawn: (x: number,y: number,z: number,vx: number,vy: number,vz: number,life: number) => void;
}
export interface DebrisChunk {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  ang: THREE.Vector3;
  life: number;
  base: THREE.Vector3;
  squash: number;
  hit: boolean;
}
let sparks: ParticleSystem | null=null, dust: ParticleSystem | null=null; const debrisPool: DebrisChunk[]=[];
export function initParticles(scene: THREE.Scene){
  const mk=(n: number,color: THREE.ColorRepresentation,size: number,opacity: number,add: boolean): ParticleSystem=>{
    const pos=new Float32Array(n*3);
    for(let i=0;i<n;i++) pos[i*3+1]=-100;
    const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(pos,3));
    const m=new THREE.PointsMaterial({size,color,transparent:true,opacity,map:softCircleTex,depthWrite:false,
      blending:add?THREE.AdditiveBlending:THREE.NormalBlending});
    const pts=new THREE.Points(g,m); pts.frustumCulled=false; scene.add(pts);
    return {pts,pos,vel:new Float32Array(n*3),life:new Float32Array(n),n,head:0,
      spawn(x,y,z,vx,vy,vz,life){ const i=this.head; this.head=(this.head+1)%this.n;
        this.pos[i*3]=x;this.pos[i*3+1]=y;this.pos[i*3+2]=z;
        this.vel[i*3]=vx;this.vel[i*3+1]=vy;this.vel[i*3+2]=vz; this.life[i]=life; }};
  };
  sparks=mk(500,0xffb84d,.16,.95,true);
  dust=mk(600,0xbfa07c,.6,.3,false);
  const dGeo=new THREE.BoxGeometry(.21,.06,.29);
  const dMats=[std(0x39424f,.5,.7),std(0x8a94a2,.35,.8),std(0x7f1d1d,.5,.3),std(0x6e3b1e,.9,.05)];
  for(let i=0;i<46;i++){
    const mesh=new THREE.Mesh(dGeo,dMats[i%4]); mesh.visible=false; mesh.castShadow=true; scene.add(mesh);
    debrisPool.push({mesh,vel:new THREE.Vector3(),ang:new THREE.Vector3(),life:0,base:new THREE.Vector3(1,1,1),squash:1,hit:false});
  }
}
// Episode hygiene for seeded/training resets (agent layer calls this before
// reseeding): the pools are module-global and otherwise outlive a derby —
// airborne debris from the previous episode would land during the next
// episode's countdown and draw Math.random (dust puffs) from its freshly
// seeded stream. Zeroing lives here keeps episodes independent. Live play
// never calls this; only seeded/training resets do.
export function resetParticles(): void{
  for(const sys of [sparks,dust]){
    if(!sys) continue;
    sys.life.fill(0);
    for(let i=0;i<sys.n;i++) sys.pos[i*3+1]=-100;
    sys.head=0;
    sys.pts.geometry.attributes.position.needsUpdate=true;
  }
  for(const d of debrisPool){ d.life=0; d.hit=false; d.mesh.visible=false; }
}

export function spawnSparks(p: THREE.Vector3,count: number,power = 6){
  if(!sparks) return;
  for(let i=0;i<count;i++){
    const a=rand(0,Math.PI*2), e=rand(.2,1.2), sp=rand(power*.3,power), ce=Math.cos(e);
    sparks.spawn(p.x,p.y,p.z,Math.cos(a)*sp*ce,Math.sin(e)*sp*.7,Math.sin(a)*sp*ce,rand(.25,.7));
  }
}
// Live debris slots, for the car-interaction pass in damage.ts. A chunk that
// has been hit (d.hit) is flying/squashed and must not trigger again.
export function forEachLiveDebris(fn: (d: DebrisChunk) => void){
  for(const d of debrisPool) if(d.life>0) fn(d);
}
export function kickDebris(d: DebrisChunk,vx: number,vy: number,vz: number){
  d.vel.set(vx,vy,vz);
  d.ang.set(rand(-9,9),rand(-9,9),rand(-9,9));
  d.squash=.32; d.hit=true; d.life=Math.min(d.life,.7);
}
export function spawnDebris(p: THREE.Vector3,count: number,power = 5){
  let spawned=0;
  for(const d of debrisPool){
    if(spawned>=count) break;
    if(d.life>0) continue;
    d.life=rand(2.0,3.4); d.mesh.visible=true;
    d.mesh.position.copy(p); d.base.setScalar(rand(.85,1.9)); d.squash=1; d.hit=false;
    d.mesh.scale.copy(d.base);
    d.mesh.rotation.set(rand(0,3),rand(0,3),rand(0,3));
    d.vel.set(rand(-1,1),rand(.6,1.6),rand(-1,1)).normalize().multiplyScalar(rand(power*.4,power));
    d.ang.set(rand(-9,9),rand(-9,9),rand(-9,9));
    spawned++;
  }
}
export function spawnDust(p: THREE.Vector3,vx: number,vz: number,count = 1){
  if(!dust) return;
  for(let i=0;i<count;i++) dust.spawn(p.x+rand(-.3,.3),Math.max(.25,p.y),p.z+rand(-.3,.3),vx+rand(-.8,.8),rand(.5,1.6),vz+rand(-.8,.8),rand(.7,1.5));
}
export function updateParticles(dt: number){
  const upd=(sys: ParticleSystem | null,grav: number,drag: number)=>{
    if(!sys) return;
    const dr=Math.max(0,1-drag*dt);
    for(let i=0;i<sys.n;i++){
      if(sys.life[i]<=0) continue;
      sys.life[i]-=dt;
      const j=i*3;
      if(sys.life[i]<=0){ sys.pos[j+1]=-100; continue; }
      sys.vel[j+1]-=grav*dt;
      sys.vel[j]*=dr; sys.vel[j+2]*=dr;
      sys.pos[j]+=sys.vel[j]*dt; sys.pos[j+1]+=sys.vel[j+1]*dt; sys.pos[j+2]+=sys.vel[j+2]*dt;
      if(sys.pos[j+1]<.05) sys.pos[j+1]=.05;
    }
    sys.pts.geometry.attributes.position.needsUpdate=true;
  };
  upd(sparks,11,.6); upd(dust,-.35,1.4);
  for(const d of debrisPool){
    if(d.life<=0) continue;
    d.life-=dt;
    if(d.life<=0){ d.mesh.visible=false; continue; }
    d.vel.y-=12*dt;
    d.mesh.position.addScaledVector(d.vel,dt);
    if(d.mesh.position.y<.04){
      d.mesh.position.y=.04;
      if(d.vel.y<-1.2){ // hard touchdown: fold flat and puff dust, no bounce
        d.squash=Math.max(.38,d.squash*.75);
        spawnDust(d.mesh.position,d.vel.x*.2,d.vel.z*.2,2);
      }
      d.vel.y=0;
      const fr=Math.max(0,1-7*dt);
      d.vel.x*=fr; d.vel.z*=fr; d.ang.multiplyScalar(fr);
    }
    d.mesh.rotation.x+=d.ang.x*dt; d.mesh.rotation.y+=d.ang.y*dt; d.mesh.rotation.z+=d.ang.z*dt;
    const shrink=d.life<.4?Math.max(d.life/.4,.001):1;
    d.mesh.scale.set(d.base.x*shrink,d.base.y*shrink*d.squash,d.base.z*shrink);
  }
}

