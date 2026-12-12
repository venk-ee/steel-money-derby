import * as THREE from 'three';
import { rand, seededRand } from '../core/utils';
import { S } from '../core/state';
import { std, darkSteelMat, steelMat, box, disposeObject } from './meshKit';
import { concreteTex, corrugatedTex, rollupTex, neonTex, posterTex, softCircleTex } from './textures';
import { buildCarMesh } from './carMesh';
import { applyStudioEnvironment } from './renderer';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
export const garageScene = new THREE.Scene();
garageScene.background = new THREE.Color(0x0a0e18);
garageScene.fog = new THREE.Fog(0x0a0e18, 26, 70);
interface GarageRefs {
  neonMat?: THREE.MeshBasicMaterial;
  turntable?: THREE.Group;
  lamps?: THREE.Group[];
  shafts?: THREE.MeshBasicMaterial[];
  fan?: THREE.Group;
  motes?: THREE.Points;
}
export const garageRefs: GarageRefs = {};
let showcase: THREE.Group | null = null, turntable: THREE.Group | null = null;
let heroCamera: THREE.PerspectiveCamera | null = null, heroControls: OrbitControls | null = null, heroFramed = false;
// ~7.7m out at y=2.2 toward the default azimuth: hero 3/4 that fills the gap between panels.
const HERO_POS = new THREE.Vector3(5, 2.2, 5.7);
const HERO_TARGET = new THREE.Vector3(0, .9, 0);
export function buildGarage(){
  const s=garageScene;
  s.add(new THREE.HemisphereLight(0x8fb4d8,0x1a140e,.5));
  const spot=new THREE.SpotLight(0xffd9a0,260,40,.62,.45,1.6);
  spot.position.set(2.5,8.4,2.5); spot.target.position.set(0,0,0);
  spot.castShadow=true; spot.shadow.mapSize.set(2048,2048); spot.shadow.bias=-.0004; spot.shadow.normalBias=.04;
  s.add(spot,spot.target);
  const fill=new THREE.PointLight(0x7dd7ff,26,26,1.8); fill.position.set(-9,5,7); s.add(fill);
  const warm=new THREE.PointLight(0xff9a3d,20,22,1.8); warm.position.set(9,4,-7); s.add(warm);
  // Cool rim from back-left so paint edges pop as the car rotates through it; < key intensity, no shadow cost.
  const rim=new THREE.SpotLight(0x6fb7ff,90,30,.5,.65,2);
  rim.position.set(-7,4.5,-8); rim.target.position.set(0,.8,0);
  s.add(rim,rim.target);

  // Polished concrete: env gives a soft reflection pool under the car, not a mirror.
  const floorMat=new THREE.MeshStandardMaterial({map:concreteTex,roughness:.6,metalness:.15,envMapIntensity:.5});
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(36,34),floorMat);
  floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; s.add(floor);
  const lineMat=std(0xc9a227,.8,.05);
  [[0,-4.6,7,.14],[-3.5,0,.14,9.3],[3.5,0,.14,9.3]].forEach(([x,z,w,d])=>{
    const l=new THREE.Mesh(new THREE.PlaneGeometry(w,d),lineMat);
    l.rotation.x=-Math.PI/2; l.position.set(x,.012,z); l.receiveShadow=true; s.add(l);
  });
  for(let i=0;i<5;i++){
    const st=new THREE.Mesh(new THREE.CircleGeometry(rand(.5,1.2),18),std(0x0b0b0d,.25,.4));
    st.rotation.x=-Math.PI/2; st.position.set(rand(-10,10),.015,rand(-9,9)); st.scale.y=.6; s.add(st);
  }

  const wallMat=new THREE.MeshStandardMaterial({map:corrugatedTex,roughness:.7,metalness:.35});
  const mkWall=(w: number,h: number,d: number,x: number,y: number,z: number,ry = 0)=>{ const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),wallMat); m.position.set(x,y,z); m.rotation.y=ry; m.receiveShadow=true; s.add(m); return m; };
  mkWall(36,10,.4,0,5,-14);
  mkWall(.4,10,34,-16,5,1); mkWall(.4,10,34,16,5,1);
  mkWall(12,10,.4,-12,5,16); mkWall(12,10,.4,12,5,16); mkWall(12,3.4,.4,0,8.3,16);
  const ceil=new THREE.Mesh(new THREE.PlaneGeometry(36,34),std(0x14181f,.95,.1));
  ceil.rotation.x=Math.PI/2; ceil.position.set(0,10,1); s.add(ceil);
  // Joists flush to ceiling (top y=10) and embedded in both side walls (ends ±16.5 vs inner faces ±15.8).
  for(let i=-3;i<=3;i++) box(33,.5,.3,darkSteelMat,0,9.75,i*4+1,s);

  const door=new THREE.Mesh(new THREE.BoxGeometry(12,6.6,.25),new THREE.MeshStandardMaterial({map:rollupTex,roughness:.6,metalness:.4}));
  door.position.set(0,3.3,15.8); door.receiveShadow=true; s.add(door);
  const doorGlow=new THREE.Mesh(new THREE.PlaneGeometry(12,.16),new THREE.MeshBasicMaterial({color:0xffca7a}));
  doorGlow.position.set(0,.09,15.65); doorGlow.rotation.y=Math.PI; s.add(doorGlow);

  const winMat=std(0x1d2f42,.2,.6,{emissive:0x39597a,emissiveIntensity:.16}); // dim night glass, not floating blue slabs
  const winFrameMat=std(0x232b36,.5,.6);
  // Framed windows set into the back wall (inner face z=-13.8), flanking the sign board
  // (ends ±5.62): inner pair moved outboard to ±7.6 and down to y=6.9 so glass never covers the neon.
  [-12.4,-7.6,7.6,12.4].forEach(x=>{
    box(3.7,1.9,.05,winFrameMat,x,6.9,-13.775,s); // frame plate flush/embedded in wall face, border shows around glass
    box(3.4,1.6,.05,winMat,x,6.9,-13.75,s);
    box(.09,1.6,.05,winFrameMat,x,6.9,-13.705,s); // mullions proud of the glass
    box(3.4,.09,.05,winFrameMat,x,6.9,-13.705,s);
    box(3.9,.1,.16,winFrameMat,x,5.9,-13.72,s); // sill, back embedded in wall
  });
  box(11.24,2.99,.06,std(0x11151c,.7,.4),0,6.4,-13.77,s); // neon sign board flush to wall face
  const neonMat=new THREE.MeshBasicMaterial({map:neonTex,transparent:true,side:THREE.DoubleSide});
  const neon=new THREE.Mesh(new THREE.PlaneGeometry(11,2.75),neonMat);
  neon.position.set(0,6.4,-13.72); s.add(neon); garageRefs.neonMat=neonMat;

  const posters: [THREE.CanvasTexture, number, number, number, number][]=[
    [posterTex('DERBY NIGHT','SATURDAYS • STEEL MONEY','#7f1d1d','#ffe9c4'),-15.74,3.6,-6,Math.PI/2],
    [posterTex('BIG BLOCKS ONLY','NO REPLACEMENT FOR DISPLACEMENT','#173a5e','#bfe3ff'),-15.74,3.6,5,Math.PI/2],
    [posterTex('HIT HARD','DRIVE HOME ON THE TRAILER','#14532d','#d1fae5'),15.74,3.6,-4,-Math.PI/2],
    [posterTex('SAFETY THIRD','WEAR A HELMET, WHY NOT','#713f12','#fde68a'),15.74,3.6,7,-Math.PI/2],
  ];
  posters.forEach(([tex,x,y,z,ry])=>{
    // Backing board flush to the side wall (inner face ±15.8); poster plane .06 off the wall, .02 proud of its board.
    box(.04,2.62,2.02,std(0x1c2129,.8,.3),x+Math.sign(x)*.04,y,z,s);
    const p=new THREE.Mesh(new THREE.PlaneGeometry(1.9,2.5),new THREE.MeshStandardMaterial({map:tex,roughness:.9,side:THREE.DoubleSide}));
    p.position.set(x,y,z); p.rotation.y=ry; p.receiveShadow=true; s.add(p);
  });

  turntable=garageRefs.turntable=new THREE.Group(); s.add(turntable);
  const disc=new THREE.Mesh(new THREE.CylinderGeometry(3.5,3.65,.18,40),std(0x2a313c,.45,.7));
  disc.position.y=.09; disc.receiveShadow=true; disc.castShadow=true; turntable.add(disc);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(3.42,.045,8,48),std(0xff8c1a,.4,.4,{emissive:0xff7a00,emissiveIntensity:.22})); // under bloom threshold: accent, not a portal
  ring.rotation.x=Math.PI/2; ring.position.y=.19; turntable.add(ring);

  const lift=new THREE.Group(); lift.position.set(-10.5,0,-8); lift.rotation.y=.25; s.add(lift);
  [-2.1,2.1].forEach(x=>box(.45,4.6,.6,std(0x2c4a66,.55,.45),x,2.3,0,lift));
  box(4.7,.4,.5,std(0x2c4a66,.55,.45),0,4.5,0,lift);
  [[-1.6,-.7],[1.6,-.7],[-1.6,.7],[1.6,.7]].forEach(([x,z])=>{ const a=box(1.4,.12,.18,darkSteelMat,x,.5,z,lift); a.rotation.y=(x<0?1:-1)*.5; });

  const shelfG=new THREE.Group(); shelfG.position.set(14.6,0,2); shelfG.rotation.y=-Math.PI/2; s.add(shelfG);
  for(let i=0;i<4;i++) box(6,.09,.7,darkSteelMat,0,.6+i*1.05,0,shelfG);
  [-3,3].forEach(x=>box(.12,4.2,.7,darkSteelMat,x,2.1,0,shelfG));
  const canCols=[0xdc2626,0x2563eb,0xeab308,0x16a34a,0xf97316];
  const sr=seededRand(99);
  for(let lvl=0;lvl<4;lvl++) for(let i=0;i<11;i++){
    const x=-2.7+i*.54+sr()*.15, y=.72+lvl*1.05;
    if(sr()>.72){ box(.4,.5,.45,std([0x8a6b42,0x5b6b82,0x713f12][Math.floor(sr()*3)],.8,.1),x,y+.175,0,shelfG); }
    else { const can=new THREE.Mesh(new THREE.CylinderGeometry(.11,.11,.34,10),std(canCols[Math.floor(sr()*5)],.4,.6)); can.position.set(x,y+.095,0); can.castShadow=true; shelfG.add(can); }
  }

  box(2.2,1.5,.9,std(0xb91c1c,.4,.5),9.5,.75,-12.6,s);
  for(let i=0;i<4;i++) box(1.9,.06,.95,steelMat,9.5,.35+i*.36,-12.6,s);
  box(3.6,.14,1.1,std(0x6b4a2a,.75,.15),5.2,.95,-13.1,s);
  [[-1.6,-.4],[1.6,-.4],[-1.6,.4],[1.6,.4]].forEach(([x,z])=>box(.12,.9,.12,darkSteelMat,5.2+x,.45,-13.1+z,s));
  box(.8,.35,.5,darkSteelMat,4.4,1.2,-13.1,s);
  box(.9,.6,.6,std(0x3a4552,.5,.7),6.3,1.32,-13.1,s); // bottom rests on the bench top (y=1.02)
  [-.22,.22].forEach(x=>box(.24,.2,.66,steelMat,6.3+x,1.72,-13.1,s));

  function tireStack(x: number,z: number,n: number){
    for(let i=0;i<n;i++){
      const t=new THREE.Mesh(new THREE.TorusGeometry(.4,.17,10,20),std(0x0d0d0f,.95,.02));
      t.rotation.x=Math.PI/2; t.rotation.z=rand(0,3);
      t.position.set(x+rand(-.03,.03),.18+i*.33,z+rand(-.03,.03)); t.castShadow=t.receiveShadow=true; s.add(t);
    }
  }
  tireStack(-13.5,8,4); tireStack(-12.4,9.2,3); tireStack(13,12,5); tireStack(14,11,2); tireStack(-8,-12.8,3);

  [[-14,12,0x2456a6],[-13.1,12.8,0x8a3421],[13.5,-11,0x2456a6]].forEach(([x,z,c])=>{
    const b=new THREE.Mesh(new THREE.CylinderGeometry(.42,.42,1.05,16),std(c,.55,.4));
    b.position.set(x,.52,z); b.castShadow=true; s.add(b);
    const r=new THREE.Mesh(new THREE.TorusGeometry(.43,.03,6,20),darkSteelMat);
    r.rotation.x=Math.PI/2; r.position.set(x,.75,z); s.add(r);
  });
  [[-5.5,4.5],[6,-5],[-7,-3]].forEach(([x,z])=>{
    const cone=new THREE.Mesh(new THREE.ConeGeometry(.3,.75,14),std(0xf4670f,.7,.05));
    cone.position.set(x,.37,z); cone.castShadow=true; s.add(cone);
    const band=new THREE.Mesh(new THREE.CylinderGeometry(.2,.24,.16,14),std(0xf8fafc,.6,.05));
    band.position.set(x,.42,z); s.add(band);
    box(.55,.05,.55,std(0xd1540f,.7,.05),x,.025,z,s);
  });
  box(.2,.28,1.9,darkSteelMat,-15.72,.7,-2,s); // spare bumper hung flush on the left wall (inner face x=-15.8)
  const spareHood=box(.08,1.3,1.5,std(0x7f1d1d,.45,.35),-15.62,.66,-.2,s); spareHood.rotation.z=.18; // hood panel leaning on the left wall: bottom edge on the floor, top edge against the wall
  box(1.1,.09,.5,std(0xdc2626,.5,.3),-4.2,.045,3.4,s).rotation.y=.6;
  box(.6,.28,.3,std(0x2563eb,.45,.5),3.8,.14,4.6,s).rotation.y=-.4;

  garageRefs.lamps=[]; garageRefs.shafts=[];
  [-6,0,6].forEach(z=>{
    const lg=new THREE.Group(); lg.position.set(0,9.6,z-1); s.add(lg);
    const cord=new THREE.Mesh(new THREE.CylinderGeometry(.02,.02,2.9,6),darkSteelMat); cord.position.y=-1.05; lg.add(cord); // top reaches the ceiling (group y9.6 + .4 = 10)
    const shade=new THREE.Mesh(new THREE.ConeGeometry(.55,.45,18,1,true),std(0x1f5130,.4,.6,{side:THREE.DoubleSide}));
    shade.position.y=-2.3; lg.add(shade);
    const bulb=new THREE.Mesh(new THREE.SphereGeometry(.11,10,8),new THREE.MeshBasicMaterial({color:0xffd9a0}));
    bulb.position.y=-2.45; lg.add(bulb);
    // Fake volumetric: additive open cone, apex in shade to ~2.2m floor pool; group sway carries it. Low opacity: DoubleSide stacks front+back.
    const shaftMat=new THREE.MeshBasicMaterial({color:0xffd9a0,transparent:true,opacity:.01,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.FrontSide}); // FrontSide only: camera inside a cone shouldn't stack both walls
    const shaft=new THREE.Mesh(new THREE.ConeGeometry(2.2,7.3,32,1,true),shaftMat);
    shaft.position.y=-5.95; shaft.renderOrder=5; lg.add(shaft);
    garageRefs.shafts!.push(shaftMat);
    garageRefs.lamps!.push(lg);
  });

  const fan=new THREE.Group(); fan.position.set(-15.7,6.4,10); fan.rotation.y=Math.PI/2; s.add(fan);
  const fr=new THREE.Mesh(new THREE.TorusGeometry(.85,.06,8,24),darkSteelMat); fan.add(fr);
  const fanPlate=new THREE.Mesh(new THREE.CylinderGeometry(.98,.98,.05,24),darkSteelMat); fanPlate.rotation.x=Math.PI/2; fanPlate.position.z=-.06; fan.add(fanPlate); // mounting plate embedded in the left wall face
  const fanHub=new THREE.Mesh(new THREE.CylinderGeometry(.13,.13,.4,12),darkSteelMat); fanHub.rotation.x=Math.PI/2; fanHub.position.z=-.02; fan.add(fanHub); // hub shaft runs from the plate into the blade centre
  const blades=new THREE.Group(); fan.add(blades);
  for(let i=0;i<3;i++){ const bl=box(.24,1.35,.03,std(0x9aa5b5,.4,.7),0,0,0,blades); bl.rotation.z=i*Math.PI*2/3; }
  blades.children.forEach(bl=>{ (bl as THREE.Mesh).geometry.translate(0,.34,0); });
  garageRefs.fan=blades;

  const n=260, pos=new Float32Array(n*3);
  for(let i=0;i<n;i++){ pos[i*3]=rand(-6,6); pos[i*3+1]=rand(.3,6); pos[i*3+2]=rand(-6,6); }
  const dg=new THREE.BufferGeometry(); dg.setAttribute('position',new THREE.BufferAttribute(pos,3));
  const motes=new THREE.Points(dg,new THREE.PointsMaterial({size:.055,color:0xffe2b0,transparent:true,opacity:.55,map:softCircleTex,depthWrite:false}));
  s.add(motes); garageRefs.motes=motes;
}
buildGarage();
applyStudioEnvironment(garageScene); // Lit indoor space: paint/chrome need an env to reflect.

// Direct calls always frame; refreshShowcase's auto-call below is once-only. controls optional:
// without it OrbitControls keeps its own target (0,1.1,0), near enough to HERO_TARGET.
export function frameShowcase(camera?: THREE.PerspectiveCamera | null, controls?: OrbitControls | null){
  if(!camera) return;
  heroCamera=camera; if(controls) heroControls=controls;
  camera.position.copy(HERO_POS);
  if(heroControls) heroControls.target.copy(HERO_TARGET);
  camera.lookAt(HERO_TARGET);
  camera.fov=62; camera.updateProjectionMatrix();
  heroFramed=true;
}

export function refreshShowcase(camera?: THREE.PerspectiveCamera | null, controls?: OrbitControls | null){
  if(camera){ heroCamera=camera; if(controls) heroControls=controls; }
  if(showcase){ turntable!.remove(showcase); disposeObject(showcase); }
  const built=buildCarMesh(S.cfg);
  showcase=built.group;
  const wr=built.dims.radius;
  showcase.position.y=.18 + (wr + .36 - wr*.4) ;
  showcase.rotation.y=.5;
  turntable!.add(showcase);
  // Once only and only with a known camera, so rebuilds never fight the user's orbit.
  if(!heroFramed) frameShowcase(heroCamera, heroControls);
}

export function rotateShowcase(dt: number){ if(turntable) turntable.rotation.y += dt*.30; }
export function animateGarage(dt: number, elapsed: number){
  if(garageRefs.fan) garageRefs.fan.rotation.z += dt*10;
  if(garageRefs.motes){ garageRefs.motes.rotation.y += dt*.02; garageRefs.motes.position.y = Math.sin(elapsed*.4)*.12; }
  if(garageRefs.neonMat && Math.random()<.012){ garageRefs.neonMat.opacity=.55; setTimeout(()=>{ if(garageRefs.neonMat) garageRefs.neonMat.opacity=1; },70); }
  if(garageRefs.lamps) garageRefs.lamps.forEach((l,i)=>{ const p=Math.sin(elapsed*.7+i*2.1); l.rotation.z=p*.022; if(garageRefs.shafts?.[i]) garageRefs.shafts[i].opacity=.01+p*.0025; });
}
