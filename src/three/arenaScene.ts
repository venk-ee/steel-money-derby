import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarConfig } from '../core/types';
import { rand, seededRand } from '../core/utils';
import { ARENA, RAMP, PILE_SPOTS, TIRE_SPOTS } from '../core/parts';
import { std, darkSteelMat, steelMat, box } from './meshKit';
import { mudTex, chainlinkTex, crowdTex, bannerTex, canvasTex } from './textures';
import { buildCarMesh } from './carMesh';
import { initParticles } from './particles';
import { initCrowd, initTracksideCrowd } from './crowd';
import { applyStudioEnvironment } from './renderer';
export const arenaScene = new THREE.Scene();
const pileMeshes: THREE.Mesh[] = [];
// Re-poses the mud-pile meshes from PILE_SPOTS (called by startDerby after
// rollPileSpots, before createWorld reads the same spots for physics).
export function layoutPiles(): void {
  for (let i = 0; i < pileMeshes.length; i++) {
    const spot = PILE_SPOTS[i];
    if (spot) pileMeshes[i]!.position.set(spot.x, .05, spot.z);
  }
}
const tireStackRoots: THREE.Object3D[] = [];
// Re-poses tire-stack roots (web GLB clones or procedural fallback groups) from
// TIRE_SPOTS. Roots register when the async GLB load settles, reading the then-
// current spots; later derbies move the registered roots via this call.
export function layoutTireStacks(): void {
  for (let i = 0; i < tireStackRoots.length; i++) {
    const spot = TIRE_SPOTS[i];
    if (spot) tireStackRoots[i]!.position.set(spot.x, 0, spot.z);
  }
}
arenaScene.background = new THREE.Color(0x16233c);
arenaScene.fog = new THREE.Fog(0x16233c, 95, 320);
export function buildArena(){
  const s=arenaScene;
  s.add(new THREE.HemisphereLight(0x8fb0d8,0x352413,.85));
  const moon=new THREE.DirectionalLight(0xbdd4ff,2.15);
  moon.position.set(-45,60,-30); moon.castShadow=true;
  moon.shadow.mapSize.set(2048,2048);
  moon.shadow.camera.left=-70; moon.shadow.camera.right=70; moon.shadow.camera.top=62; moon.shadow.camera.bottom=-62;
  moon.shadow.camera.far=180; moon.shadow.bias=-.0006; moon.shadow.normalBias=.06;
  s.add(moon);
  // r160 physical lights (candela + decay). Spots: 1700/~67^1.6≈2.0 at centre, but angle .62 +
  // penumbra .9 spread it into a soft pool instead of a stamped disc; decay 1.6 gentles falloff.
  [[-(ARENA.hw+4),-(ARENA.hd+3)],[ARENA.hw+4,-(ARENA.hd+3)],[-(ARENA.hw+4),ARENA.hd+3],[ARENA.hw+4,ARENA.hd+3]].forEach(([x,z],i)=>{
    if(i===0||i===3){ // diagonal pair: real SpotLights aimed centre-ish so their pools overlap mid-ring
      const sp=new THREE.SpotLight(0xffd9a0,1700,120,.62,.9,1.6);
      // Targets pulled 30% toward centre with a ±3 m offset, spreading the two pools toward opposite halves.
      sp.position.set(x,12,z); sp.target.position.set(-x*.30+(i===0?3:-3),0,-z*.30+(i===0?-3:3)); s.add(sp,sp.target);
      // No spot shadows: the grazing spot angle made shadow acne patches on roofs/barriers; moon shadow covers grounding.
    } else { // remaining pair stay omni point lights (no shadows)
      const pl=new THREE.PointLight(0xffd9a0,240,95,1.7); pl.position.set(x,12,z); s.add(pl);
    }
  });

  // Gradient sky dome: fog colour at the horizon (so fogged ground melts into it) deepening to
  // near-black-blue at the zenith, with a faint warm band hugging the horizon (yard light haze).
  // Drawn first with no depth write; stars (r280) and moon sit inside it (r380 < far 600).
  // scene.background stays as the fallback colour behind/around the dome.
  const skyDome=new THREE.Mesh(new THREE.SphereGeometry(380,24,16),new THREE.ShaderMaterial({
    uniforms:{ uHorizon:{value:new THREE.Color(0x16233c)}, uZenith:{value:new THREE.Color(0x060b1a)}, uGlow:{value:new THREE.Color(0x4a3f38)} },
    vertexShader:`varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader:`
      uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uGlow; varying vec3 vDir;
      void main(){
        float h=normalize(vDir).y;
        vec3 c=mix(uHorizon,uZenith,pow(smoothstep(0.0,0.55,h),0.85));
        c+=uGlow*exp(-abs(h-0.015)*16.0)*0.14; // faint warm haze band just above the horizon line
        gl_FragColor=vec4(c,1.0);
      }`,
    side:THREE.BackSide, depthWrite:false, fog:false,
  }));
  skyDome.frustumCulled=false; skyDome.renderOrder=-10; s.add(skyDome);

  const outer=new THREE.Mesh(new THREE.PlaneGeometry(340,340),std(0x18211a,1,.02));
  outer.rotation.x=-Math.PI/2; outer.position.y=-.05; outer.receiveShadow=true; s.add(outer);
  // Mud tiling break-up: the 512² mud tile repeats ~10×7 and its arc strokes read as a grid from
  // chase/arena cams. Per-vertex low-frequency tint patches (same mesh — no z-fighting risk) shift
  // brightness/temperature in ~25-40m blobs unrelated to the tile period, masking the repetition.
  const mudGeo=new THREE.PlaneGeometry(ARENA.hw*2+18,ARENA.hd*2+18,56,42);
  {
    const pos=mudGeo.attributes.position, cols=new Float32Array(pos.count*3);
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i), y=pos.getY(i);
      const a=.5+.5*Math.sin(x*.17+Math.sin(y*.13)*1.8+Math.sin((x+y)*.07)*1.2);
      const b=.5+.5*Math.sin(y*.23+Math.sin(x*.15)*1.6);
      const warm=.5+.5*Math.sin((x-y)*.09+2.1);
      const tone=.74+.30*a+.12*b; // ~0.74..1.16 multiplier
      cols[i*3]=tone*(.96+.07*warm); cols[i*3+1]=tone*(.94+.04*warm); cols[i*3+2]=tone*(.95-.03*warm);
    }
    mudGeo.setAttribute('color',new THREE.BufferAttribute(cols,3));
  }
  const mud=new THREE.Mesh(mudGeo,
    new THREE.MeshStandardMaterial({map:mudTex,roughness:.87,metalness:.05,color:0xc9b295,vertexColors:true}));
  mud.rotation.x=-Math.PI/2; mud.position.y=0; mud.receiveShadow=true; s.add(mud);

  const lineMat=std(0xe8e2d2,.8,.02);
  lineMat.polygonOffset=true; lineMat.polygonOffsetFactor=-1; lineMat.polygonOffsetUnits=-1; // pulled toward camera in depth: lines win over mud without fighting it
  [[0,-ARENA.hd,ARENA.hw*2,.35],[0,ARENA.hd,ARENA.hw*2,.35],[-ARENA.hw,0,.35,ARENA.hd*2],[ARENA.hw,0,.35,ARENA.hd*2]].forEach(([x,z,w,d])=>{
    const l=new THREE.Mesh(new THREE.PlaneGeometry(w,d),lineMat);
    l.rotation.x=-Math.PI/2; l.position.set(x,.025,z); s.add(l);
  });
  const pudMat=std(0x18242f,.05,.15,{transparent:true,opacity:.82});
  pudMat.polygonOffset=true; pudMat.polygonOffsetFactor=-2; pudMat.polygonOffsetUnits=-2; // stronger pull than lines: puddles sit above lines/mud in depth
  pudMat.userData.keepEnv=true; pudMat.envMapIntensity=.5; // still glints, but no longer a grey mirror (keepEnv opts out of the .25 night traversal)
  for(let i=0;i<9;i++){
    const pudGeo=new THREE.CircleGeometry(rand(1.4,3.6),24);
    const pr=seededRand(100+i*13);
    const s1=pr()*6.28,s2=pr()*6.28,s3=pr()*6.28;
    const pp=pudGeo.attributes.position;
    for(let k=1;k<pp.count;k++){ const px=pp.getX(k),py=pp.getY(k),pl=Math.hypot(px,py); if(!pl) continue;
      const th=Math.atan2(py,px), js=1+.16*Math.sin(3*th+s1)+.10*Math.sin(5*th+s2)+.07*Math.sin(9*th+s3);
      pp.setXY(k,px*js,py*js); }
    const p=new THREE.Mesh(pudGeo,pudMat);
    p.rotation.x=-Math.PI/2; p.position.set(rand(-ARENA.hw+6,ARENA.hw-6),.045+(i%3)*.006,rand(-ARENA.hd+5,ARENA.hd-5)); // lifted clear of lines (.025) so puddle/lines/mud stay separated
    p.scale.y=.55; p.receiveShadow=true; s.add(p);
  }
  const pileMat=std(0x4a3520,1,.02);
  for(let i=0;i<PILE_SPOTS.length;i++){
    const spot=PILE_SPOTS[i]!;
    let pileGeo: THREE.BufferGeometry=new THREE.IcosahedronGeometry(spot.r,2); // widened: mergeVertices below returns plain BufferGeometry
    const pp=pileGeo.attributes.position, vs=new THREE.Vector3();
    // Hash noise on position (not per-vertex index) so polyhedron's duplicated verts displace together — no torn faces.
    for(let k=0;k<pp.count;k++){ vs.set(pp.getX(k),pp.getY(k),pp.getZ(k));
      const h=Math.sin(vs.x*127.1+vs.y*311.7+vs.z*74.7+i*17.3)*43758.5453, f=1+((h-Math.floor(h))-.5)*.5;
      vs.multiplyScalar(f); pp.setXYZ(k,vs.x,vs.y,vs.z); }
    pileGeo=mergeVertices(pileGeo); // weld duplicated verts (hash above displaces coincident verts identically, so merge is safe) for smooth shading
    pileGeo.computeVertexNormals();
    const pile=new THREE.Mesh(pileGeo,pileMat);
    pile.scale.y=spot.scaleY;
    pile.position.set(spot.x,.05,spot.z);
    pile.castShadow=pile.receiveShadow=true; s.add(pile); pileMeshes.push(pile);
  }
  // .85-deep segments: centre offset .43 puts inner faces on the physics walls (±hw/±hd).
  const barMats=[0xb91c1c,0xe8e2d2,0xf4670f,0xe8e2d2].map(c=>std(c,.65,.15));
  const capMat=std(0x2a313c,.6,.4);
  const segLen=6;
  function barrierRun(x0: number,z0: number,x1: number,z1: number){
    const dx=x1-x0,dz=z1-z0,length=Math.hypot(dx,dz),n=Math.floor(length/segLen),ang=Math.atan2(dx,dz);
    for(let i=0;i<n;i++){
      const t=(i+.5)/n;
      const seg=box(.85,1.05,segLen+.15,barMats[i%4],x0+dx*t,0.55,z0+dz*t,s);
      seg.rotation.y=ang;
      const cap=box(.91,.12,segLen+.15,capMat,x0+dx*t,1.12,z0+dz*t,s); cap.rotation.y=ang;
    }
  }
  const bx=ARENA.hw+.43, bz=ARENA.hd+.43;
  barrierRun(-bx,-bz,bx,-bz); barrierRun(bx,-bz,bx,bz); barrierRun(bx,bz,-bx,bz); barrierRun(-bx,bz,-bx,-bz);
  const tireGeo=new THREE.TorusGeometry(.42,.18,9,18);
  const tireMats=[std(0x8a7a5a,.95,.02),std(0x151517,.95,.02)];
  function tireStack(x: number,z: number,n: number,h = 0){
    const g=new THREE.Group(); g.position.set(x,0,z); s.add(g); tireStackRoots.push(g);
    for(let i=0;i<n;i++){
      const t=new THREE.Mesh(tireGeo,tireMats[i%2]);
      t.rotation.x=Math.PI/2; t.position.set(rand(-.04,.04),.18+i*.34+h,rand(-.04,.04));
      t.castShadow=t.receiveShadow=true; g.add(t);
    }
  }
  const eachMesh=(root: THREE.Object3D,fn:(mesh: THREE.Mesh)=>void)=>root.traverse(o=>{
    const mesh=o as THREE.Mesh;
    if(mesh.isMesh) fn(mesh);
  });
  // Async web props miss the .25 night-env traversal at the bottom; .35 keeps them in the night range.
  const tuneWebProp=(root: THREE.Object3D)=>eachMesh(root,mesh=>{
    mesh.castShadow=mesh.receiveShadow=true;
    for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])
      if((m as THREE.MeshStandardMaterial)?.isMeshStandardMaterial) (m as THREE.MeshStandardMaterial).envMapIntensity=.35;
  });
  // Web Wheels Stack replaces the procedural corner stacks; tori return only if it fails (silent fallback).
  const stackRand=seededRand(7);
  new GLTFLoader().load('assets/web/props/a6ce9805-6de2-48e9-b435-69677938e011.glb', gltf=>{
    for(const {x,z} of TIRE_SPOTS){
      const c=gltf.scene.clone(true); // node scale x100 is inside the file; x1.7 gives ~1.1m wide / 1.0m tall
      c.position.set(x,0,z); c.rotation.y=stackRand()*Math.PI*2; c.scale.setScalar(1.7);
      tuneWebProp(c); s.add(c); tireStackRoots.push(c);
    }
  }, undefined, ()=>{ for(const {x,z} of TIRE_SPOTS) tireStack(x,z,3); });

  const rampG=new THREE.Group(); rampG.position.set(...(RAMP.pos as [number, number, number])); rampG.rotation.z=RAMP.angle; s.add(rampG);
  box(RAMP.half[0]*2,.14,RAMP.half[2]*2,std(0x5b4a33,.8,.2),0,0,0,rampG);
  const chevTex=canvasTex(256,256,(g,w,h)=>{ g.fillStyle='#8a6d2f'; g.fillRect(0,0,w,h); g.fillStyle='#1c1c1e';
    for(let y=-40;y<h+40;y+=64){ g.beginPath(); g.moveTo(0,y+40); g.lineTo(w/2,y); g.lineTo(w,y+40); g.lineTo(w,y+64); g.lineTo(w/2,y+24); g.lineTo(0,y+64); g.fill(); } },2,1);
  const chev=new THREE.Mesh(new THREE.PlaneGeometry(RAMP.half[0]*2,RAMP.half[2]*2),new THREE.MeshStandardMaterial({map:chevTex,roughness:.8}));
  chev.rotation.x=-Math.PI/2; chev.position.y=.10; rampG.add(chev); // y .10 vs slab top .07: .03 clear separation, no z-fight
  const legE1=box(.18,2.1,.18,darkSteelMat,0,0,0,s); legE1.position.set(RAMP.pos[0]+3.2,1.0,-2.4);
  const legE2=legE1.clone(); legE2.position.z=2.4; s.add(legE2);

  const fenceMat=new THREE.MeshBasicMaterial({map:chainlinkTex,alphaTest:.5,side:THREE.DoubleSide}); // .3 let mip-blended texels pass (bright perforated sheet); .5 keeps only wire cores, holes stay open
  const postGeo=new THREE.CylinderGeometry(.07,.07,8,8);
  function fence(w: number,x: number,z: number,ry: number){
    const f=new THREE.Mesh(new THREE.PlaneGeometry(w,8),fenceMat);
    f.position.set(x,4.0,z); f.rotation.y=ry; s.add(f);
    for(let i=-w/2;i<=w/2;i+=8){ const post=new THREE.Mesh(postGeo,darkSteelMat); post.position.set(x+Math.cos(ry)*i,4,z-Math.sin(ry)*i); s.add(post); }
  }
  fence(ARENA.hw*2+10,0,-ARENA.hd-4.5,0); fence(ARENA.hw*2+10,0,ARENA.hd+4.5,Math.PI);
  fence(ARENA.hd*2+10,-ARENA.hw-4.5,0,Math.PI/2); fence(ARENA.hd*2+10,ARENA.hw+4.5,0,-Math.PI/2);

  const stand=new THREE.Group(); stand.position.set(0,0,-ARENA.hd-11); s.add(stand);
  const standMat=std(0x2c3646,.8,.3);
  for(let i=0;i<4;i++) box(72,1.1,2.2,standMat,0,.6+i*1.05,-i*2.1,stand);
  const crowd=new THREE.Mesh(new THREE.PlaneGeometry(70,4.6),new THREE.MeshBasicMaterial({map:crowdTex}));
  crowd.name='crowdTexturePlane'; // fallback only; hidden by crowd.ts once the 3D crowd loads (it sits in front of the tiers)
  crowd.position.set(0,2.6,1.2); crowd.rotation.x=-.32; stand.add(crowd);
  [-34,0,34].forEach(x=>box(.35,9,.35,darkSteelMat,x,4.5,-6.5,stand));
  [-36,36].forEach(x=>box(.45,8.95,.45,darkSteelMat,x,4.475,-8,stand)); // corner posts near roof back corners, up to its underside
  const roof=box(76,.3,10,std(0x1b2536,.7,.4),0,9.1,-3.4,stand); roof.rotation.x=.06;
  initCrowd(stand);
  const banner=new THREE.Mesh(new THREE.PlaneGeometry(34,5.5),new THREE.MeshBasicMaterial({map:bannerTex}));
  banner.position.set(0,8.8,-ARENA.hd-5.2); s.add(banner); // high sign: crowd rows stay visible below it
  const banner2=new THREE.Mesh(new THREE.PlaneGeometry(34,5.5),new THREE.MeshBasicMaterial({map:bannerTex}));
  banner2.position.set(0,8.8,ARENA.hd+6.5); banner2.rotation.y=Math.PI; s.add(banner2); // raised clear of trackside rows, mirrors north banner
  // Banner supports: poles just behind each plane (.25 away from centre), ground to banner top.
  const bannerPoleGeo=new THREE.CylinderGeometry(.16,.16,11.6,8);
  [-15.5,15.5].forEach(x=>{
    const poleN=new THREE.Mesh(bannerPoleGeo,steelMat); poleN.position.set(x,5.8,-ARENA.hd-5.45); poleN.castShadow=true; s.add(poleN);
    const poleS=new THREE.Mesh(bannerPoleGeo,steelMat); poleS.position.set(x,5.8,ARENA.hd+6.75); poleS.castShadow=true; s.add(poleS);
  });
  // Stepped earth bank grounds trackside rows 1-3: after the PI turn their feet are z=hd+7.6/9.7/11.8 at y=1.05/2.1/3.15; row 0 stands on outer ground.
  const bankMat=std(0x5f4a33,.95,.02); // lifted from near-black: risers must read as steps through the fence/back view
  [[1.05,ARENA.hd+7.7],[2.1,ARENA.hd+9.8],[3.15,ARENA.hd+11.9]].forEach(([top,z])=>box(76,top,2.1,bankMat,0,top/2,z,s));
  initTracksideCrowd(s);

  const lampMat=new THREE.MeshBasicMaterial({color:0xfff2cf});
  lampMat.color.setRGB(2.2,2.0,1.7); // HDR >1: heads stay bright white through tone mapping
  [[-(ARENA.hw+8),-(ARENA.hd+7)],[ARENA.hw+8,-(ARENA.hd+7)],[-(ARENA.hw+8),ARENA.hd+7],[ARENA.hw+8,ARENA.hd+7]].forEach(([x,z])=>{
    const g=new THREE.Group(); g.position.set(x,0,z); s.add(g);
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.22,.3,13,10),darkSteelMat); pole.position.y=6.5; pole.castShadow=true; g.add(pole);
    box(3.4,.9,.4,darkSteelMat,0,13,-.2,g);
    // Plane fronts are +Z, which lookAt aims at the origin; lamps sit on the housing's +Z face.
    [-1.1,0,1.1].forEach(dx=>{ const lp=new THREE.Mesh(new THREE.PlaneGeometry(.85,.6),lampMat); lp.position.set(dx,13,.02); g.add(lp); });
    g.lookAt(0,0,0);
  });
  // Cheap volumetric shafts: one open cone per head, apex at the head, base toward the opposite
  // ring edge. Fresnel + length fade (shared shader) so edges dissolve into haze from any angle —
  // looking along/inside a beam no longer shows a hard silhouette wedge.
  const beamMat=new THREE.ShaderMaterial({
    uniforms:{ uColor:{value:new THREE.Color(0xffd9a0)}, uOpacity:{value:.10} },
    vertexShader:`
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vViewDir;
      void main(){
        vUv=uv;
        vec4 mv=modelViewMatrix*vec4(position,1.0);
        vNormal=normalMatrix*normal;
        vViewDir=-mv.xyz;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      uniform vec3 uColor; uniform float uOpacity;
      varying vec2 vUv; varying vec3 vNormal; varying vec3 vViewDir;
      void main(){
        float ndv=abs(dot(normalize(vNormal),normalize(vViewDir)));
        float fres=1.0-ndv;
        float lenFade=pow(vUv.y,1.5); // cone uv.y=1 at apex/head, 0 at base
        // Pure fresnel peaks AT the silhouette (screenshot: hard converging rails from the side).
        // Body term (path length: bright face-on, 0 at silhouette) + fresnel rim term tapered by
        // sqrt(ndv) so grazing walls still glow when looking along the beam, but every edge fades out.
        float body=pow(ndv,1.5)*.85;
        float rim=pow(fres,2.0)*pow(ndv,.5)*.3;
        float a=uOpacity*lenFade*(body+rim);
        gl_FragColor=vec4(uColor,a);
      }`,
    transparent:true, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.FrontSide, fog:false,
  });
  [[-(ARENA.hw+8),-(ARENA.hd+7)],[ARENA.hw+8,-(ARENA.hd+7)],[-(ARENA.hw+8),ARENA.hd+7],[ARENA.hw+8,ARENA.hd+7]].forEach(([x,z])=>{
    const head=new THREE.Vector3(x,13,z), target=new THREE.Vector3(-x*.45,0,-z*.45).lerp(new THREE.Vector3(x,13,z),.15);
    const beam=new THREE.Mesh(new THREE.ConeGeometry(8,head.distanceTo(target),24,1,true),beamMat);
    beam.position.copy(head).add(target).multiplyScalar(.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),head.clone().sub(target).normalize());
    beam.renderOrder=5; s.add(beam);
  });

  const wreckCols=['#9333ea','#eab308','#dc2626'];
  [[-(ARENA.hw+10),10,.7],[ARENA.hw+12,-8,2.2],[-20,ARENA.hd+16.5,3.4]].forEach(([x,z,ry],i)=>{ // wreck 3 nudged south clear of the bank (back face now at hd+12.95)
    const wc: CarConfig={body:i===1?'sedan':'muscle',engine:'v8',drive:'rwd',front:'stock',rear:'stock',cage:'none',tires:'slick',color:wreckCols[i],accent:'#111827',number:'66',name:'WRECK',rust:85};
    const wm=buildCarMesh(wc);
    wm.group.position.set(x,.62,z); wm.group.rotation.y=ry; wm.group.scale.y=.82;
    wm.bodyG.rotation.z=.04*i+(i===2?.13:0);
    s.add(wm.group);
  });
  // Web Quaternius sedan as a 4th wreck; the procedural wrecks above are the silent fallback if it fails.
  new GLTFLoader().load('assets/web/cars/59a67a6c-490e-472e-bae6-5a4d2541f1c7.glb', gltf=>{
    const wreck=gltf.scene;
    eachMesh(wreck,mesh=>{
      if(!mesh.material) return;
      const recolour=(m: THREE.Material)=>{
        const stdM=m as THREE.MeshStandardMaterial;
        if(!stdM?.isMeshStandardMaterial||!stdM.name?.toLowerCase().includes('blue')) return m;
        const c=stdM.clone(); c.color.set(0x2f6f68); c.roughness=.82; c.metalness=.25; return c;
      };
      mesh.material=Array.isArray(mesh.material)?mesh.material.map(recolour):recolour(mesh.material);
    });
    tuneWebProp(wreck);
    wreck.position.set(-(ARENA.hw+12),0,-14); wreck.rotation.y=.9; wreck.scale.setScalar(1.05); // true-metre file, front +Z: yaw is purely aesthetic here
    s.add(wreck);
  }, undefined, ()=>{});
  // Web Quaternius sports coupe opposite the sedan (east side); silent fallback: other wrecks stay as-is.
  new GLTFLoader().load('assets/web/cars/e6410e19-a88f-4158-bc91-c19fccf85028.glb', gltf=>{
    const sports=gltf.scene;
    const paint: Record<string, [number, number, number] | undefined>={orange:[0x4a7d74,.75,.25],darkorange:[0x6b5847,.85,.2]};
    eachMesh(sports,mesh=>{
      if(!mesh.material) return;
      const recolour=(m: THREE.Material)=>{
        const stdM=m as THREE.MeshStandardMaterial;
        const tone=(stdM?.isMeshStandardMaterial&&paint[stdM.name?.toLowerCase()]) as [number, number, number] | undefined;
        if(!tone) return m;
        const c=stdM.clone(); c.color.set(tone[0]); c.roughness=tone[1]; c.metalness=tone[2]; return c;
      };
      mesh.material=Array.isArray(mesh.material)?mesh.material.map(recolour):recolour(mesh.material);
    });
    tuneWebProp(sports);
    sports.position.set(ARENA.hw+14,.01,16); sports.rotation.y=-2.3; // wheels sit 1cm under in the file: lift .01; front +Z, nose angled at the ring
    s.add(sports);
  }, undefined, ()=>{});
  // Two-tone pines: a darker wide lower cone + a lighter, greener upper cone so the silhouette
  // separates from the dark outer ground at distance (single near-black cones read as floating
  // triangles in arena view). Seeded per-tree scale/yaw/hue pair keeps the ring from looking stamped.
  const treePairs: [THREE.Material, THREE.Material][]=[
    [std(0x14261a,1,.02),std(0x22402a,1,.02)],
    [std(0x18291e,1,.02),std(0x27502e,1,.02)],
    [std(0x111f26,1,.02),std(0x1d3440,1,.02)],
  ];
  const trunkMat=std(0x3a2a18,.95,.02);
  const tr=seededRand(4);
  for(let i=0;i<26;i++){
    const a=tr()*Math.PI*2, rad=78+tr()*47, x=Math.cos(a)*rad, z=Math.sin(a)*rad;
    if(z<-40 && Math.abs(x)<55) continue;
    const tg=new THREE.Group(); tg.position.set(x,0,z); tg.rotation.y=tr()*Math.PI*2;
    tg.scale.setScalar(.85+tr()*.5); s.add(tg);
    const [lowerMat,upperMat]=treePairs[Math.floor(tr()*3)];
    const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.22,.34,3.4,7),trunkMat); trunk.position.y=1.7; tg.add(trunk);
    const coneR=1.9+tr()*1.0, coneH=4.6+tr()*2.2;
    const cone=new THREE.Mesh(new THREE.ConeGeometry(coneR,coneH,8),lowerMat); cone.position.y=3.2+coneH/2; cone.castShadow=true; tg.add(cone);
    const top=new THREE.Mesh(new THREE.ConeGeometry(coneR*.58,coneH*.62,8),upperMat);
    top.position.y=3.2+coneH*.78; tg.add(top); // overlaps the lower cone's upper third: stepped two-tone read
  }
  const n=700, sp=new Float32Array(n*3);
  for(let i=0;i<n;i++){
    const a=rand(0,Math.PI*2), e=rand(.12,1.4), r=280;
    sp[i*3]=Math.cos(a)*Math.cos(e)*r; sp[i*3+1]=Math.sin(e)*r; sp[i*3+2]=Math.sin(a)*Math.cos(e)*r;
  }
  const sg=new THREE.BufferGeometry(); sg.setAttribute('position',new THREE.BufferAttribute(sp,3));
  const stars=new THREE.Points(sg,new THREE.PointsMaterial({size:1.4,color:0xcfe0ff,transparent:true,opacity:.85,fog:false}));
  stars.frustumCulled=false; s.add(stars);
  const moonMesh=new THREE.Mesh(new THREE.CircleGeometry(9,24),new THREE.MeshBasicMaterial({color:0xe8f0ff,fog:false}));
  moonMesh.position.set(-150,125,-190); moonMesh.lookAt(0,0,0); s.add(moonMesh);
  initParticles(s);
}
buildArena();
applyStudioEnvironment(arenaScene);
// Night mood: faint env on existing surfaces only; cars added later set their own envMapIntensity.
arenaScene.traverse(o=>{
  const mesh=o as THREE.Mesh;
  if(!mesh.isMesh) return;
  for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material])
    if((m as THREE.MeshStandardMaterial)?.isMeshStandardMaterial && !m.userData?.shared && !m.userData?.keepEnv) (m as THREE.MeshStandardMaterial).envMapIntensity=.25; // shared trims keep full env in the garage too; keepEnv = deliberate per-material value (puddles)
});
