import * as THREE from 'three';
import { V3, clamp, seededRand } from '../core/utils';
import { BODIES, TIRES } from '../core/parts';
import type { BodyId, BuiltCar, Car, CarConfig, PanelDamage } from '../core/types';
import { numberTex } from './textures';
import { std, steelMat, darkSteelMat, chromeMat, box, tubeBetween, roundedBox } from './meshKit';
// disposeObject skips them (see meshKit.ts).
// Deformation/axle constants. Dent quantities are derived in deformCar() from impact physics/geometry:
// E = 0.5·μ·v² (μ = reduced mass of victim/attacker; physicsMass is kg/10 per stats.ts, so E is in game-joules),
// panel thickness t from body width, falloff radius R = K·sqrt(depth·len), len = body length.
// Panel-motion/glass numbers are fractions of the 0..100 panelDamage scale unless a unit (rad, m) is given.
const STEEL_YIELD=2.55e5; // game-J/m^3 effective plastic work density of the buckling sheet section; with deformCar's formula mu=80, len=5, wid=2 gives v=6->0.073 m, 12->0.146 m, 18->0.218 m. Lowered from 5.0e5 after staged-hit measurement (single 16 m/s front hit dented only ~0.13 m): depth scales as 1/sqrt(YIELD), so this is ~1.4x deeper.
export const DEFORM_MIN_SPEED_MS=1.7; // m/s: aligned with the damage threshold in damage.ts (impact>=1.7 takes damage), so every damaging hit can dent. Measured: a 1.70 m/s hit dealt 0.70 damage with 0 mm dent at the old 2.2 gate; at 2.36 m/s the dent depth is already ~31 mm at STEEL_YIELD=2.55e5.
const SHEET_PER_HALF_WIDTH=0.014; // m per m: panelThickness = this*(wid/2) (~0.014 m section proxy at wid=2 m)
const DENT_SPREAD_K=2.2; // dimensionless: R = K*sqrt(depth*L)
const DENT_RADIUS_MIN_M=0.35, DENT_RADIUS_MAX_M=0.9; // m, falloff clamp
const MAX_DENT_FRACTION=0.13; // * min(len,wid) [m] -> ~0.25 m per-hit cap at car scale
const CUMULATIVE_DENT_CAP=2.0; // * maxDent safety cap on summed per-vertex offsets
const DENT_MAX_VERTS_PER_HIT=2500; // dimensionless safeguard on verts moved per hit
const PANEL_EXTRUDE_STEPS=8; // extrusion layers across a panel's width, so dent vertices exist at panel centres
export const DETACH_BUMPER_PANEL=75; // panelDamage (0..100) at which a bumper sheds its retention
export const DETACH_DOOR_PANEL=88; // panelDamage (0..100) at which a door sheds its retention (hinges/latch hold longer than bumper mounts)
const POSE_CURVE_EXP=0.8; // pose fraction = (panelDamage/100)^exp in applyDamageVisual: light-hit screenshots at panel~8 showed linear poses invisible (e.g. hood lift 0.023 rad after 3x4 m/s front hits); ^0.8 gives ~+66% early response at panel 8 and is identical at panel 0 and 100
const HOOD_LIFT_RAD=0.75, TRUNK_LIFT_RAD=0.5, DOOR_TILT_RAD=0.24, ROOF_TILT_RAD=0.06; // rad at panelDamage=100
const DOOR_BULGE_M=0.09, ROOF_DROP_M=0.10, BODY_DROP_M=0.05, BUMPER_SLIDE_M=0.18, FENDER_SLIDE_M=0.15; // m at panelDamage=100
const WHEEL_DEFLATE=0.12; // radial scale loss at full deficit (wheel panel=100 or tire flat) -> s=0.88
const FLAT_TIRE_CONDITION=25; // tire condition (0..100) below which the tire reads flat (full deficit)
const GLASS_OPACITY_LOSS=0.45; // opacity fraction lost at stress=1 (roof/hood panelDamage=100)
const GLASS_WHITEN=0.65; // colour lerp fraction toward pale at stress=1
const AXLE_TUBE_FRACTION=0.12, DIFF_RADIUS_FRACTION=0.32, SHAFT_RADIUS_FRACTION=0.08; // * wheel radius [m] -> tube / diff / shaft radii
const FWD_DIFF_BOOST=1.35; // dimensionless radius multiplier for a FWD transaxle diff
const GLASS_BASE_COLOR=new THREE.Color(0x0d1a26), GLASS_PALE_COLOR=new THREE.Color(0xaebfc4);
const TIRE_VISUAL_WIDTH_SCALE=.85; // visual-only lathe width factor (radius stays physics): lets a realistic track tuck the tire outer face flush with the body side (see track in buildCarMesh)
const tireMat=std(0x0a0a0c,.92,.02), lugMat=std(0x17181b,.92,.02);
const grooveMat=std(0x050506,.95,.02), sidewallMat=std(0x232528,.88,.02);
[tireMat,lugMat,grooveMat,sidewallMat].forEach(m=>m.userData.shared=true);

// Rim diameter is ~57% of tire diameter so sidewall reads. Spokes/hub are centred in the
// tire width (wheels are fitted L/R from one mesh by the physics transform), with the
// brake disc recessed behind them; geometry is cached per car so all four wheels share it.
export interface WheelGeometries {
  tireGeo: THREE.LatheGeometry; barrelGeo: THREE.CylinderGeometry; brakeGeo: THREE.CylinderGeometry;
  lipGeo: THREE.TorusGeometry; capRingGeo: THREE.TorusGeometry; ringGeo: THREE.TorusGeometry;
  grooveGeo: THREE.TorusGeometry; spokeGeo: THREE.BoxGeometry; hubGeo: THREE.CylinderGeometry;
  nutGeo: THREE.CylinderGeometry; valveGeo: THREE.CylinderGeometry; blockGeo: THREE.BoxGeometry | null;
}
export interface WheelCache { key: string | null; geo: WheelGeometries | null; }
export function makeWheelMesh(cfg: CarConfig, cache: WheelCache | null = null){
  const t=TIRES[cfg.tires]||TIRES.slick;
  const R=t.radius, W=t.width*TIRE_VISUAL_WIDTH_SCALE, beadR=R*.57;
  let G=cache?.geo&&cache.key===cfg.tires?cache.geo:null;
  if(!G){
    const prof=[[.57,-.46],[.66,-.50],[.76,-.49],[.86,-.44],[.94,-.36],[.985,-.30],[1,-.22],[1,0],[1,.22],[.985,.30],[.94,.36],[.86,.44],[.76,.49],[.66,.50],[.57,.46]]
      .map(([r,a])=>new THREE.Vector2(r*R,a*W));
    const tireGeo=new THREE.LatheGeometry(prof,30); tireGeo.rotateZ(Math.PI/2);
    const barrelGeo=new THREE.CylinderGeometry(beadR,beadR,W*.88,28,1,true); barrelGeo.rotateZ(Math.PI/2);
    const brakeGeo=new THREE.CylinderGeometry(R*.62,R*.62,W*.30,28); brakeGeo.rotateZ(Math.PI/2);
    const lipGeo=new THREE.TorusGeometry(beadR,.02,8,36); lipGeo.rotateY(Math.PI/2);
    const capRingGeo=new THREE.TorusGeometry(R*.17,.014,6,24); capRingGeo.rotateY(Math.PI/2);
    const ringGeo=new THREE.TorusGeometry(R*.78,.012,6,40); ringGeo.rotateY(Math.PI/2);
    const grooveGeo=new THREE.TorusGeometry(R-.006,.010,6,40); grooveGeo.rotateY(Math.PI/2);
    const spokeGeo=new THREE.BoxGeometry(W*.52,R*.45,R*.16);
    const hubGeo=new THREE.CylinderGeometry(R*.17,R*.17,W*.62,18); hubGeo.rotateZ(Math.PI/2);
    const nutGeo=new THREE.CylinderGeometry(R*.045,R*.045,W*.70,6); nutGeo.rotateZ(Math.PI/2);
    const valveGeo=new THREE.CylinderGeometry(.011,.013,.07,6);
    const blockGeo=cfg.tires==='knobby'?new THREE.BoxGeometry(W*.56,.06,.17):null;
    G={tireGeo,barrelGeo,brakeGeo,lipGeo,capRingGeo,ringGeo,grooveGeo,spokeGeo,hubGeo,nutGeo,valveGeo,blockGeo};
    if(cache){ cache.key=cfg.tires; cache.geo=G; }
  }
  const grp=new THREE.Group();
  const add=(geo: THREE.BufferGeometry,mat: THREE.Material,x = 0,y = 0,z = 0)=>{ const m=new THREE.Mesh(geo,mat); m.position.set(x,y,z); m.castShadow=true; grp.add(m); return m; };
  add(G.tireGeo,tireMat);
  add(G.barrelGeo,steelMat);
  add(G.brakeGeo,darkSteelMat);
  [-1,1].forEach(s=>{
    add(G.lipGeo,steelMat,s*W*.40);
    add(G.capRingGeo,chromeMat,s*W*.305);
    add(G.ringGeo,sidewallMat,s*W*.475);
    if(cfg.tires!=='knobby') add(G.grooveGeo,grooveMat,s*W*.11);
    const va=.93;
    const valve=add(G.valveGeo,darkSteelMat,s*W*.31,Math.cos(va)*R*.50,Math.sin(va)*R*.50);
    valve.rotation.x=va;
  });
  for(let i=0;i<5;i++){
    const a=.3+i/5*Math.PI*2;
    const spoke=add(G.spokeGeo,steelMat,0,Math.cos(a)*R*.345,Math.sin(a)*R*.345);
    spoke.rotation.x=a;
    const na=a+Math.PI/5;
    add(G.nutGeo,darkSteelMat,0,Math.cos(na)*R*.105,Math.sin(na)*R*.105);
  }
  add(G.hubGeo,steelMat);
  if(G.blockGeo){
    for(let i=0;i<14;i++){
      const a=i/14*Math.PI*2;
      const block=add(G.blockGeo,lugMat,0,Math.cos(a)*(R+.005),Math.sin(a)*(R+.005));
      block.rotation.set(a,i%2?-.26:.26,0);
    }
  }
  grp.userData.radius=R;
  return grp;
}

// Side-silhouette stations in world Z/Y (front = -Z). bf/br = greenhouse base front/rear,
// roofF/roofR = top of windshield / rear glass. Derived from each body's cabPos/cabLen.
interface CarProfile { noseY: number; cowlY: number; deckY: number; tailY: number; bf: number; br: number; roofF: number; roofR: number; beltY: number; }
const PROFILES: Record<BodyId, CarProfile>={
  muscle:{noseY:.16,cowlY:.34,deckY:.30,tailY:.20,bf:-.28,br:1.55,roofF:-.06,roofR:.92,beltY:.52},
  sedan: {noseY:.15,cowlY:.36,deckY:.34,tailY:.19,bf:-.72,br:1.02,roofF:-.58,roofR:.30,beltY:.54},
  wagon: {noseY:.16,cowlY:.37,deckY:.38,tailY:.17,bf:-.68,br:2.12,roofF:-.55,roofR:2.00,beltY:.56},
  pickup:{noseY:.20,cowlY:.41,deckY:.42,tailY:.26,bf:-.92,br:.35,roofF:-.79,roofR:.27,beltY:.58},
  compact:{noseY:.15,cowlY:.33,deckY:.31,tailY:.18,bf:-.52,br:1.42,roofF:-.34,roofR:.82,beltY:.50},
};
function interpY(pts: number[][],z: number){
  if(z<=pts[0][0]) return pts[0][1];
  for(let i=1;i<pts.length;i++) if(z<=pts[i][0]){ const [z0,y0]=pts[i-1],[z1,y1]=pts[i]; return y0+(y1-y0)*(z-z0)/Math.max(1e-6,z1-z0); }
  return pts[pts.length-1][1];
}
// Point at distance d from a toward b (used to inset shape corners for quadratic rounding:
// the corner itself becomes the control point, so endpoints/extremes stay put).
function insetPt(a: [number,number],b: [number,number],d: number): [number,number]{
  const dx=b[0]-a[0], dy=b[1]-a[1], l=Math.hypot(dx,dy)||1;
  return [a[0]+dx/l*d,a[1]+dy/l*d];
}
// Shape space is (s=-Z front-positive, Y); rotateY(90deg) maps s->world -Z and extrusion -> world X.
// bevelSegments=4 keeps the rolled edge highlight smooth (2 steps read as facets); curveSegments=32
// subdivides profile curves so flat-shaded sidewall facets along the silhouette don't band.
function extrudeProfile(shape: THREE.Shape,totalWidth: number,mat: THREE.Material,bevT = .03,bevS = .02,parent: THREE.Object3D | null = null){
  const depth=Math.max(.01,totalWidth-bevT*2);
  const geo=new THREE.ExtrudeGeometry(shape,{depth,steps:PANEL_EXTRUDE_STEPS,bevelEnabled:true,bevelThickness:bevT,bevelSize:bevS,bevelSegments:4,curveSegments:32});
  geo.computeBoundingBox();
  const bb=geo.boundingBox!;
  geo.translate(0,0,-(bb.min.z+bb.max.z)/2);
  geo.rotateY(Math.PI/2);
  const m=new THREE.Mesh(geo,mat);
  m.castShadow=true; m.receiveShadow=true;
  if(parent) parent.add(m);
  return m;
}

export function buildCarMesh(c: CarConfig, _opts={}): BuiltCar{
  const b=BODIES[c.body], P=PROFILES[c.body]||PROFILES.muscle;
  const len=b.len, wid=b.width, cabH=b.cabH;
  const wheelbase=len*.62, wr=TIRES[c.tires].radius;
  // Track (wheel centreline): sized so the knobby outer face (track/2 + .34*.85/2) lands flush
  // with the lower-body side (wid*.92/2 = sideX below): muscle 1.505 m, 2.0 m bodies 1.551 m, compact 1.349 m.
  // Slicks then tuck .017 m, wide tires sit .043 m proud. Feeds vehicles.ts connection points + visuals.
  const track=wid*.92-TIRES.knobby.width*TIRE_VISUAL_WIDTH_SCALE;
  const wheelY=-.36+wr*.4, bottomY=-.30;
  const archR=wr+.13, archTopY=wheelY+archR; // bevel shrinks the cut by ~bevS (.03 on lower body), leaving ~wr+.10 clearance (keep >= ~wr+.07)
  const frontPeakY=Math.max(P.cowlY-.02,archTopY+.045), rearDeckY=Math.max(P.deckY+.01,archTopY+.02);
  const peakZ=-(wheelbase/2+.25), noseTopZ=-len/2+.38, tailTopZ=len/2-.38;
  const hoodTopAt=(()=>{ const pts=[[noseTopZ,P.noseY+.05],[peakZ,frontPeakY],[P.bf,P.cowlY]]; return (z: number)=>interpY(pts,z); })();
  const deckTopAt=(()=>{ const pts=[[P.bf,P.cowlY],[wheelbase/2,rearDeckY],[tailTopZ,P.deckY+.02],[len/2,P.tailY+.04]]; return (z: number)=>interpY(pts,z); })();
  const sideX=wid*.46, roofSlabY=.44+cabH*.92, glassTopY=roofSlabY-.02;

  const group=new THREE.Group();
  const bodyG=new THREE.Group(); group.add(bodyG);
  // Deformables register only extruded panels (lower body, greenhouse band, hood,
  // trunk, door skins); wheels/glass/plates/rust never dent in place.
  const deformables: THREE.Mesh[]=[];
  function registerDeformable(mesh: THREE.Mesh){
    const pos=mesh.geometry.attributes.position;
    mesh.userData.basePos=new Float32Array(pos.array); // pristine verts; dents are offsets from these
    mesh.userData.dentOff=new Float32Array(pos.array.length); // cumulative deformation, starts at zero
    mesh.geometry.computeBoundingSphere();
    deformables.push(mesh);
    return mesh;
  }
  const paint=new THREE.MeshPhysicalMaterial({color:new THREE.Color(c.color).getHex(),roughness:.38,metalness:.15,clearcoat:.55,clearcoatRoughness:.3,envMapIntensity:.8});
  const paintDark=paint.clone(); paintDark.color.multiplyScalar(.72);
  const accentMat=std(new THREE.Color(c.accent).getHex(),.4,.3);
  const glassMat=new THREE.MeshPhysicalMaterial({color:0x0d1a26,roughness:.18,metalness:.9,clearcoat:.5,clearcoatRoughness:.12,envMapIntensity:.85,transparent:true});
  const rustMat=std(0x6e3b1e,.95,.05);
  const darkTrimMat=std(0x14181f,.55,.55);
  const linerMat=std(0x0b0c0e,.95,.05,{side:THREE.DoubleSide});
  const woodMat=std(0x4a3421,.85,.35);
  const rustSeed=(c.number||'').split('').reduce((s,ch)=>s+ch.charCodeAt(0),13)+Math.round(len*10);
  const rr=seededRand(rustSeed);

  const dyB=bottomY-wheelY, dxA=Math.sqrt(Math.max(.01,archR*archR-dyB*dyB));
  const eastA=Math.asin(dyB/archR), westA=Math.PI-eastA;
  const sRearWheel=-wheelbase/2, sFrontWheel=wheelbase/2;
  const sRearCorner=Math.max(sRearWheel-dxA-.12,-len/2+.10), sFrontCorner=Math.min(sFrontWheel+dxA+.12,len/2-.10);
  const sNose=len/2-.38, sPeak=-peakZ, sCowl=-P.bf, sTailTop=-tailTopZ;
  const shp=new THREE.Shape();
  shp.moveTo(sNose,P.noseY+.05);
  shp.quadraticCurveTo(sNose+.02,frontPeakY,sPeak,frontPeakY);
  shp.quadraticCurveTo((sPeak+sCowl)/2,Math.max(frontPeakY,P.cowlY)+.01,sCowl,P.cowlY);
  shp.quadraticCurveTo((sCowl+sRearWheel)/2,Math.max(P.cowlY,rearDeckY),sRearWheel,rearDeckY);
  shp.quadraticCurveTo((sRearWheel+sTailTop)/2,rearDeckY,sTailTop,P.deckY+.02);
  shp.quadraticCurveTo(sTailTop-.12,P.deckY-.03,-len/2+.03,P.tailY+.05);
  shp.quadraticCurveTo(-len/2-.02,P.tailY-.02,-len/2+.08,P.tailY-.26);
  shp.lineTo(sRearCorner+.10,bottomY+.05);
  shp.quadraticCurveTo(sRearCorner+.05,bottomY,sRearCorner,bottomY);
  shp.lineTo(sRearWheel-dxA,bottomY);
  shp.absarc(sRearWheel,wheelY,archR,westA,eastA,true);
  shp.lineTo(sFrontWheel-dxA,bottomY);
  shp.absarc(sFrontWheel,wheelY,archR,westA,eastA,true);
  shp.lineTo(sFrontCorner,bottomY);
  shp.quadraticCurveTo(sFrontCorner+.07,bottomY+.05,len/2-.03,P.noseY-.15);
  shp.quadraticCurveTo(len/2+.02,P.noseY-.01,len/2-.13,P.noseY+.045);
  shp.quadraticCurveTo(len/2-.25,P.noseY+.06,sNose,P.noseY+.05);
  const lower=registerDeformable(extrudeProfile(shp,wid*.92,paint,.0525,.03,bodyG));
  roundedBox(wid*.84,.13,Math.max(.4,wheelbase-2*archR-.12),.03,darkTrimMat,0,-.27,0,bodyG);

  // Dark arch liners just inside the cutouts so the wells don't show body paint.
  const linerGeo=new THREE.CylinderGeometry(archR-.015,archR-.015,wid*.84,20,1,true,0,Math.PI);
  linerGeo.rotateZ(Math.PI/2);
  [-1,1].forEach(sz=>{
    const liner=new THREE.Mesh(linerGeo,linerMat);
    liner.position.set(0,wheelY,sz*wheelbase/2);
    bodyG.add(liner);
  });

  const bandBottomY=Math.min(P.cowlY,deckTopAt(P.br))-.14;
  // Fastback/hatch glass runs down to the deck; other bodies end at the beltline.
  const rearGlassY=(c.body==='muscle'||c.body==='compact')?Math.min(P.beltY-.02,deckTopAt(P.br)+.06):P.beltY-.015;
  const band=new THREE.Shape();
  const bTF:[number,number]=[-P.bf,P.beltY+.01], bTR:[number,number]=[-P.br,rearGlassY+.015];
  const bFB:[number,number]=[-P.bf+.10,bandBottomY], bRB:[number,number]=[-P.br-.03,bandBottomY];
  band.moveTo(...bFB);
  band.lineTo(...insetPt(bTF,bFB,.055));
  band.quadraticCurveTo(bTF[0],bTF[1],...insetPt(bTF,bTR,.06));
  band.lineTo(...insetPt(bTR,bTF,.06));
  band.quadraticCurveTo(bTR[0],bTR[1],...insetPt(bTR,bRB,.055));
  band.lineTo(...bRB);
  band.closePath();
  registerDeformable(extrudeProfile(band,wid*.80,paint,.045,.027,bodyG));

  const sBF=-P.bf, sRF=-P.roofF, sRR=-P.roofR, sBR=-P.br;
  const tTop=(glassTopY-.07-P.beltY)/(glassTopY-P.beltY);
  const tRear=(glassTopY-.07-rearGlassY)/(glassTopY-rearGlassY);
  const gl=new THREE.Shape();
  const wsBot:[number,number]=[sBF,P.beltY-.015], rsBot:[number,number]=[sBR,rearGlassY];
  const wsTop:[number,number]=[sBF+(sRF-sBF)*tTop,glassTopY-.07], rsTop:[number,number]=[sBR+(sRR-sBR)*tRear,glassTopY-.07];
  const wsIn=insetPt(wsBot,wsTop,.055), rsIn=insetPt(rsBot,rsTop,.055);
  gl.moveTo(...wsIn);
  gl.lineTo(...wsTop);
  gl.quadraticCurveTo(sRF,glassTopY,sRF-.12,glassTopY);
  gl.lineTo(sRR+.12,glassTopY);
  gl.quadraticCurveTo(sRR,glassTopY,...rsTop);
  gl.lineTo(...rsIn);
  gl.quadraticCurveTo(rsBot[0],rsBot[1],...insetPt(rsBot,wsBot,.06));
  gl.lineTo(...insetPt(wsBot,rsBot,.06));
  gl.quadraticCurveTo(wsBot[0],wsBot[1],...wsIn);
  extrudeProfile(gl,wid*.78,glassMat,.042,.0225,bodyG);

  // Glasshouse structure on the slab sides: A/C pillars follow the windshield/rear-glass
  // edges (ws/rs profile points above), a B-pillar splits the side glass at the door rear
  // edge, and a chrome beltline strip caps the glass base seam. Pillars are centred on the
  // slab side face (x=±wid*.39, half the wid*.78 extrusion) so they sit proud of the surface.
  {
    const pillarX=wid*.39+.002;
    const slopedPillar=(p1:[number,number],p2:[number,number],width:number,mat:THREE.Material)=>{
      const z1=-p1[0], y1=p1[1], z2=-p2[0], y2=p2[1];
      const segLen=Math.hypot(z2-z1,y2-y1)+.12; // overshoot both ends into the painted band / under the roof slab
      [-1,1].forEach(s=>{
        const p=box(.042,segLen,width,mat,s*pillarX,(y1+y2)/2,(z1+z2)/2,bodyG);
        p.rotation.x=Math.atan2(z2-z1,y2-y1);
      });
    };
    const pillarAt=(z:number,width=.075)=>{
      const t=clamp((z-P.bf)/Math.max(.01,P.br-P.bf),0,1);
      const yBot=(P.beltY-.015)+(rearGlassY-(P.beltY-.015))*t-.02, yTop=glassTopY-.015;
      [-1,1].forEach(s=>box(.042,yTop-yBot,width,paint,s*pillarX,(yBot+yTop)/2,z,bodyG)); // paint, not dark trim: a black B-pillar is invisible on the black glass slab
    };
    slopedPillar(wsBot,wsTop,.085,paint); // A-pillars
    slopedPillar(rsBot,rsTop,(c.body==='muscle'||c.body==='compact')?.13:.09,paint); // C/D-pillars (wider sail on fastbacks)
    const doorLenEst=Math.min(1.12,Math.max(.78,(P.br-P.bf)*.5)); // mirrors doorLen below
    const bPillarZ=clamp(P.bf+.10+doorLenEst,P.roofF+.35,Math.max(P.roofF+.36,P.roofR-.25));
    pillarAt(bPillarZ);
    if(P.roofR-P.roofF>1.6) pillarAt((bPillarZ+P.roofR)/2); // wagon: split the long rear side glass
    { // beltline chrome strip along the glass base line wsBot->rsBot (converted to world Z/Y)
      const z1=-wsBot[0]+.03, y1=wsBot[1], z2=-rsBot[0]-.03, y2=rsBot[1];
      [-1,1].forEach(s=>{
        const strip=box(.04,.032,Math.hypot(z2-z1,y2-y1),chromeMat,s*pillarX,(y1+y2)/2,(z1+z2)/2,bodyG);
        strip.rotation.x=Math.atan2(-(y2-y1),z2-z1);
      });
    }
  }

  const roofLenZ=P.roofR-P.roofF;
  const roofSlab=roundedBox(wid*.83,.07,roofLenZ+.14,.03,paint,0,roofSlabY,(P.roofF+P.roofR)/2,bodyG);
  [-.17,.17].forEach(x=>box(.13,.006,roofLenZ*.92,accentMat,x,.037,0,roofSlab)); // painted stripes: 6 mm thick, seated on slab top (slab half-height .035)

  const hoodPivot=new THREE.Group(); hoodPivot.position.set(0,P.cowlY,P.bf); bodyG.add(hoodPivot);
  const hoodLen=P.bf-noseTopZ;
  {
    const sNoseL=sNose-sCowl, sPeakL=sPeak-sCowl;
    const noseTopLY=P.noseY+.05-P.cowlY+.02, peakLY=frontPeakY-P.cowlY+.02;
    const hs=new THREE.Shape();
    hs.moveTo(-.04,-.055);
    hs.lineTo(sNoseL-.03,P.noseY-.05-P.cowlY);
    hs.quadraticCurveTo(sNoseL+.03,noseTopLY+.01,sNoseL+.10,noseTopLY);
    hs.quadraticCurveTo((sNoseL+sPeakL)/2,frontPeakY-P.cowlY+.05,sPeakL,peakLY);
    const hsCowlCtrl:[number,number]=[sPeakL/2,Math.max(frontPeakY,P.cowlY)-P.cowlY+.04];
    hs.quadraticCurveTo(hsCowlCtrl[0],hsCowlCtrl[1],...insetPt([0,.025],hsCowlCtrl,.04));
    hs.quadraticCurveTo(0,.025,...insetPt([0,.025],[-.04,-.055],.035));
    hs.lineTo(-.04,-.055);
    registerDeformable(extrudeProfile(hs,wid*.80,paint,.033,.018,hoodPivot));
  }
  const scoopZ=(c.engine==='v8'||c.engine==='big')?P.bf-hoodLen*.42:null;
  if(scoopZ!==null){
    const yS=hoodTopAt(scoopZ)+.02;
    const scoop=roundedBox(wid*.30,.09,.5,.04,paintDark,0,yS-P.cowlY+.04,scoopZ-P.bf,hoodPivot);
    scoop.rotation.x=-Math.atan2(hoodTopAt(scoopZ+.25)-hoodTopAt(scoopZ-.25),.5);
  }
  {
    const pts=[[noseTopZ,P.noseY+.05],[peakZ,frontPeakY],[P.bf,P.cowlY]];
    for(let i=0;i<2;i++){
      const [z1,y1]=pts[i], [z2,y2]=pts[i+1];
      const segLen=Math.hypot(z2-z1,y2-y1)*.98;
      [-.17,.17].forEach(x=>{
        const st=box(.13,.015,segLen,accentMat,x,(y1+y2)/2-P.cowlY+.028,(z1+z2)/2-P.bf,hoodPivot);
        st.rotation.x=-Math.atan2(y2-y1,z2-z1);
      });
    }
  }

  const trunkPivot=new THREE.Group(); bodyG.add(trunkPivot);
  if(c.body==='wagon'||c.body==='pickup'){
    trunkPivot.position.set(0,P.deckY,P.br+.06);
  } else {
    const pivotY=deckTopAt(P.br)+.02, pivotZ=P.br+.03;
    trunkPivot.position.set(0,pivotY,pivotZ);
    const trunkLen=tailTopZ-pivotZ;
    const sTailL=(-tailTopZ)-(-pivotZ), tailLY=(P.deckY+.02)-pivotY;
    const ts=new THREE.Shape();
    ts.moveTo(sTailL,tailLY-.055);
    ts.lineTo(.04,-.055);
    ts.lineTo(...insetPt([0,.02],[.04,-.055],.03));
    ts.quadraticCurveTo(0,.02,...insetPt([0,.02],[sTailL/2,tailLY+.035],.03));
    ts.quadraticCurveTo(sTailL/2,tailLY+.035,...insetPt([sTailL,tailLY+.02],[sTailL/2,tailLY+.035],.03));
    ts.quadraticCurveTo(sTailL,tailLY+.02,...insetPt([sTailL,tailLY+.02],[sTailL,tailLY-.055],.03));
    ts.lineTo(sTailL,tailLY-.055);
    ts.closePath();
    registerDeformable(extrudeProfile(ts,wid*.78,paint,.033,.018,trunkPivot));
    if(trunkLen>.2){
      const th=-Math.atan2((P.deckY+.02)-pivotY,trunkLen);
      [-.17,.17].forEach(x=>{
        const st=box(.13,.015,trunkLen*.9,accentMat,x,tailLY/2+.028,trunkLen/2,trunkPivot);
        st.rotation.x=th;
      });
    }
  }

  if(c.body==='pickup'){
    const bedF=P.br+.10, bedR=len/2-.40, bedL=bedR-bedF, bedC=(bedF+bedR)/2;
    const bedFloorMat=std(0x1c1f24,.85,.25);
    const floorTopY=P.deckY+.045; // floor centre P.deckY+.030 + half its .03 thickness
    roundedBox(wid*.76,.03,bedL,.012,bedFloorMat,0,P.deckY+.030,bedC,bodyG);
    [-1,0,1].forEach(s=>roundedBox(.07,.012,bedL-.16,.005,darkSteelMat,s*wid*.22,floorTopY+.004,bedC,bodyG)); // longitudinal floor ribs, ~10 mm proud of the floor
    [-1,1].forEach(s=>roundedBox(.22,.07,.85,.03,paintDark,s*(wid*.40-.14),floorTopY+.02,wheelbase/2,bodyG)); // inner wheel tubs over the rear arches; outer edge tucks under the rail inner face (wid*.40-.065)
    [-1,1].forEach(s=>roundedBox(.13,.09,bedL,.035,paint,s*wid*.40,P.deckY+.045,bedC,bodyG));
    roundedBox(wid*.82,.09,.08,.035,paint,0,P.deckY+.045,bedF,bodyG);
    roundedBox(wid*.82,.09,.08,.035,paintDark,0,P.deckY+.045,bedR,bodyG);
  }

  // Doors: thin profile panels. Group origin is the door centre; applyDamageVisual tilts/offsets from there.
  const plateTex=numberTex(c.number,'#f8fafc','#111827');
  const plateMat=new THREE.MeshBasicMaterial({map:plateTex,transparent:true});
  const plateBackMat=std(0xf8fafc,.5,.05);
  const doorLen=Math.min(1.12,Math.max(.78,(P.br-P.bf)*.5));
  const doorZ=P.bf+.10+doorLen/2, doorTopY=P.beltY-.015, doorBotY=-.24;
  const doorCY=(doorTopY+doorBotY)/2, doorHH=(doorTopY-doorBotY)/2;
  function makeDoor(s: number){
    const g=new THREE.Group();
    g.userData.partSpan=doorLen; // door length [m], scales detach debris count in damage.ts
    g.position.set(s*(wid/2+.01),doorCY,doorZ);
    bodyG.add(g);
    const hl=doorLen/2, hh=doorHH, r=.07;
    const ds=new THREE.Shape();
    ds.moveTo(-hl+r,-hh); ds.lineTo(hl-r,-hh);
    ds.quadraticCurveTo(hl,-hh,hl,-hh+r); ds.lineTo(hl,hh-r);
    ds.quadraticCurveTo(hl,hh,hl-r,hh); ds.lineTo(-hl+r,hh);
    ds.quadraticCurveTo(-hl,hh,-hl,hh-r); ds.lineTo(-hl,-hh+r);
    ds.quadraticCurveTo(-hl,-hh,-hl+r,-hh);
    const panel=registerDeformable(extrudeProfile(ds,.045,paint,.01,.01,g));
    panel.position.x=-s*.062;
    // Number plate: thin rounded backing seated on the door skin's outer face (door-local
    // x=-s*.0395: panel centre -s*.062 plus half its .045 extrusion; panel is a deformable,
    // the plate is not). The art plane sits 1 mm proud of the backing face, no floating gap.
    // Texture art occupies the central 236x150 px of the 256 canvas, so the plane is scaled
    // up and the backing drawn at the visible art size (doorLen*.80 x doorLen*.47).
    {
      const plateW=doorLen*.80, plateH=doorLen*.47, r=.02, hw=plateW/2, phh=plateH/2;
      const ps=new THREE.Shape();
      ps.moveTo(-hw+r,-phh); ps.lineTo(hw-r,-phh); ps.quadraticCurveTo(hw,-phh,hw,-phh+r);
      ps.lineTo(hw,phh-r); ps.quadraticCurveTo(hw,phh,hw-r,phh);
      ps.lineTo(-hw+r,phh); ps.quadraticCurveTo(-hw,phh,-hw,phh-r);
      ps.lineTo(-hw,-phh+r); ps.quadraticCurveTo(-hw,-phh,-hw+r,-phh);
      const pg=new THREE.ExtrudeGeometry(ps,{depth:.008,bevelEnabled:true,bevelThickness:.002,bevelSize:.002,bevelSegments:2,curveSegments:10});
      pg.computeBoundingBox();
      const pbb=pg.boundingBox!, plateThick=pbb.max.z-pbb.min.z;
      pg.translate(0,0,-(pbb.min.z+pbb.max.z)/2); pg.rotateY(Math.PI/2);
      const backing=new THREE.Mesh(pg,plateBackMat);
      backing.castShadow=true; backing.receiveShadow=true;
      backing.position.set(-s*.0395+s*(plateThick/2-.0015),-.09,0);
      g.add(backing);
      const pl=new THREE.Mesh(new THREE.PlaneGeometry(plateW*(256/236),plateH*(256/150)),plateMat);
      pl.position.set(-s*.0395+s*(plateThick-.0015+.0012),-.09,0); pl.rotation.y=s*Math.PI/2; g.add(pl);
    }
    box(.018,.045,doorLen*.82,chromeMat,-s*.034,hh-.11,0,g);
    box(.02,.04,.2,chromeMat,-s*.034,hh-.19,hl-.15,g);
    return g;
  }
  const doorL=makeDoor(-1), doorR=makeDoor(1);
  const roofPl=new THREE.Mesh(new THREE.PlaneGeometry(1.05,1.05),plateMat);
  roofPl.rotation.x=-Math.PI/2; roofPl.position.set(0,.042,0); // just above the .006 roof stripes (top y=.040); no rotation.z: texture top maps to car front (-Z), so digits read upright from the chase camera behind
  roofSlab.add(roofPl);

  const stripeLen=Math.max(.4,wheelbase-2*archR-.15);
  [-1,1].forEach(s=>box(.018,.10,stripeLen,accentMat,s*(sideX+.007),-.14,0,bodyG));

  [-1,1].forEach(s=>{
    const mz=P.bf+.14, my=P.beltY+.03;
    tubeBetween(V3(s*wid*.40,my-.04,mz),V3(s*(wid*.40+.10),my+.05,mz-.02),.022,darkSteelMat,bodyG);
    roundedBox(.05,.14,.20,.02,paintDark,s*(wid*.40+.13),my+.07,mz-.02,bodyG);
    roundedBox(.044,.115,.014,.006,glassMat,s*(wid*.40+.13),my+.07,mz+.09,bodyG);
  });

  const grilleY=Math.max(.10,P.noseY-.05), lampY=Math.max(.165,P.noseY+.02);
  roundedBox(wid*.68,.17,.07,.028,darkTrimMat,0,grilleY,-len/2-.03,bodyG);
  [-.05,0,.05].forEach(dy=>box(wid*.60,.028,.02,chromeMat,0,grilleY+dy,-len/2-.07,bodyG));
  const hlMat=std(0xfff3c4,.25,.1,{emissive:0xffdf8a,emissiveIntensity:1.6});
  const tlMat=std(0x7f1d1d,.3,.2,{emissive:0xdc2626,emissiveIntensity:1.1});
  const bucketGeo=new THREE.CylinderGeometry(.09,.09,.08,16); bucketGeo.rotateX(Math.PI/2);
  const lensGeo=new THREE.CylinderGeometry(.074,.074,.03,16); lensGeo.rotateX(Math.PI/2);
  [-1,1].forEach(s=>{
    const bk=new THREE.Mesh(bucketGeo,darkTrimMat); bk.castShadow=true;
    bk.position.set(s*wid*.33,lampY,-len/2-.02); bodyG.add(bk);
    const ln=new THREE.Mesh(lensGeo,hlMat);
    ln.position.set(s*wid*.33,lampY,-len/2-.065); bodyG.add(ln);
  });
  roundedBox(wid*.80,.10,.06,.025,tlMat,0,P.tailY-.02,len/2+.025,bodyG);

  // Fender flares over each arch lip: tube outer face at sideX+.015 (centre sideX-.025 +
  // tube .04), just proud of the flush knobby/slick outer face, sunk into the body side.
  const flareGeo=new THREE.TorusGeometry(wr+.085,.04,10,24,Math.PI); flareGeo.rotateY(Math.PI/2);
  const fenders: Record<string, THREE.Object3D>={};
  ([[-1,-1,'FL'],[1,-1,'FR'],[-1,1,'RL'],[1,1,'RR']] as [number, number, string][]).forEach(([sx,sz,k])=>{
    const f=new THREE.Mesh(flareGeo,paintDark);
    f.castShadow=true;
    f.position.set(sx*(sideX-.025),wheelY,sz*wheelbase/2);
    bodyG.add(f); fenders[k]=f;
  });

  {
    const fuelZ=Math.min(len/2-.45,wheelbase/2+archR+.28);
    const fuelY=Math.min(P.deckY-.12,deckTopAt(fuelZ)-.11);
    const capGeo=new THREE.CylinderGeometry(.05,.05,.03,14); capGeo.rotateZ(Math.PI/2);
    const cap=new THREE.Mesh(capGeo,darkTrimMat);
    cap.position.set(sideX+.012,fuelY,fuelZ);
    bodyG.add(cap);
  }

  function makeBumper(type: string,front: boolean){
    const g=new THREE.Group();
    g.userData.partSpan=wid; // bumper width [m], scales detach debris count in damage.ts
    const fz=front?-1:1;
    if(type==='steel'){
      roundedBox(wid,.3,.22,.05,darkSteelMat,0,-.04,0,g);
      roundedBox(wid*.9,.07,.26,.032,steelMat,0,.13,0,g);
    } else if(type==='push'){
      roundedBox(wid,.3,.22,.05,darkSteelMat,0,-.04,0,g);
      [-.3,.3].forEach(x=>roundedBox(.1,.44,.1,.04,steelMat,x,.08,fz*.16,g));
      const bar=new THREE.Mesh(new THREE.CylinderGeometry(.045,.045,.85,10),steelMat);
      bar.rotation.z=Math.PI/2; bar.position.set(0,.26,fz*.19); bar.castShadow=true; g.add(bar);
      roundedBox(.16,.34,.14,.05,accentMat,0,-.02,fz*.2,g);
    } else if(type==='plow'){
      roundedBox(wid,.26,.2,.05,darkSteelMat,0,.02,0,g);
      const blade=roundedBox(wid*1.1,.55,.07,.03,accentMat,0,-.2,fz*.28,g); blade.rotation.x=fz*-.42;
      roundedBox(wid*1.1,.1,.09,.04,darkSteelMat,0,-.42,fz*.4,g);
    } else if(type==='heavy'){
      roundedBox(wid*1.02,.36,.3,.06,woodMat,0,-.03,0,g);
      [-.5,0,.5].forEach(x=>roundedBox(.12,.4,.34,.05,darkSteelMat,x*wid*.7,-.03,0,g));
    } else {
      roundedBox(wid*.98,.2,.16,.06,chromeMat,0,-.06,0,g);
    }
    g.position.set(0,-.05,fz*(len/2+.1));
    bodyG.add(g);
    return g;
  }
  const bumperF=makeBumper(c.front,true);
  const bumperR=makeBumper(c.rear,false);

  if(c.cage!=='none'){
    const cg=new THREE.Group(); bodyG.add(cg);
    const cm=darkSteelMat;
    const cx=wid*.405, czF=P.roofF+.03, czR=P.roofR+.03, yT=roofSlabY+.035;
    [-1,1].forEach(s=>{
      tubeBetween(V3(s*cx,P.beltY-.10,P.bf+.02),V3(s*cx,yT,czF),.035,cm,cg);
      tubeBetween(V3(s*cx,P.beltY-.10,P.br-.02),V3(s*cx,yT,czR),.035,cm,cg);
      tubeBetween(V3(s*cx,yT,czF),V3(s*cx,yT,czR),.035,cm,cg);
    });
    tubeBetween(V3(-cx,yT,czF),V3(cx,yT,czF),.035,cm,cg);
    tubeBetween(V3(-cx,yT,czR),V3(cx,yT,czR),.035,cm,cg);
    if(c.cage==='pro'){
      tubeBetween(V3(-cx,yT,czF),V3(cx,yT,czR),.028,cm,cg);
      tubeBetween(V3(cx,yT,czF),V3(-cx,yT,czR),.028,cm,cg);
      [-wid*.18,wid*.18].forEach(x=>tubeBetween(V3(x,P.beltY-.06,P.bf-.01),V3(x,yT,czF),.026,cm,cg));
      [-1,1].forEach(s=>{
        [.12,.3].forEach(y=>tubeBetween(V3(s*(sideX+.05),y,doorZ-doorLen/2+.05),V3(s*(sideX+.05),y,doorZ+doorLen/2-.05),.026,cm,cg));
      });
      const spikeZ=-len*.44, spikeY=hoodTopAt(spikeZ)+.05;
      [-.3,0,.3].forEach(x=>{
        const cone=new THREE.Mesh(new THREE.ConeGeometry(.06,.34,4),steelMat);
        cone.rotation.x=-Math.PI/2; cone.position.set(x*wid*.7,spikeY,spikeZ); cone.castShadow=true; cg.add(cone);
      });
    }
  }
  const exGeo=new THREE.CylinderGeometry(.05,.05,.4,10); exGeo.rotateX(Math.PI/2);
  const ex=new THREE.Mesh(exGeo,darkSteelMat);
  ex.position.set(wid*.3,-.27,len/2+.06); bodyG.add(ex);
  const exTip=new THREE.Mesh(new THREE.TorusGeometry(.046,.01,6,14),steelMat);
  exTip.position.set(wid*.3,-.27,len/2+.255); bodyG.add(exTip);

  const rustCount=Math.round((c.rust||0)/9);
  for(let i=0;i<rustCount;i++){
    const pr=.07+rr()*.13, sy=.6+rr()*.7;
    const p=new THREE.Mesh(new THREE.CircleGeometry(pr,7),rustMat);
    if(rr()>.55){
      const z=-len/2+.55+rr()*Math.max(.2,P.bf-.25+len/2-.55);
      const slope=Math.atan2(hoodTopAt(z+.1)-hoodTopAt(z-.1),.2);
      p.rotation.x=-Math.PI/2-slope;
      let x=(rr()-.5)*wid*.62;
      if(scoopZ!==null&&Math.abs(z-scoopZ)<.3&&Math.abs(x)<wid*.17) x=(x<0?-1:1)*wid*.27;
      p.position.set(x,hoodTopAt(z)+.032,z);
    } else {
      const s=rr()>.5?1:-1;
      let z=(rr()*2-1)*Math.max(.2,wheelbase/2-archR-.25);
      let y=-.02+rr()*.26;
      const hh2=pr*sy, yLo=bottomY+.02+hh2, yHi=deckTopAt(z)-.04-hh2;
      y=yHi>yLo?Math.min(yHi,Math.max(yLo,y)):(yLo+yHi)/2;
      // Keep patches off the number plate: relocate to the front fender zone.
      const plateCY=doorCY-.09, plateHH=doorLen*.235+.04; // matches the door plate below (centre -.09, half-height .47*doorLen/2)
      if(Math.abs(z-doorZ)<doorLen*.44&&Math.abs(y-plateCY)<plateHH){
        const zlo=-wheelbase/2+archR+.24, zhi=doorZ-doorLen/2-.18;
        z=zhi>zlo?zlo+rr()*(zhi-zlo):zhi;
        const y2=yHi>yLo; // y already clamped against the old z; deck similar in this zone
        if(!y2) y=(yLo+yHi)/2;
      }
      const onDoor=Math.abs(z-doorZ)<doorLen/2&&y>doorBotY&&y<doorTopY;
      p.position.set(s*((onDoor?wid/2-.02:sideX+.012)),y,z);
      p.rotation.y=s*Math.PI/2;
    }
    p.scale.set(1,sy,1); bodyG.add(p);
  }

  // wheels as children (garage) — arena detaches them
  const wheels: THREE.Object3D[]=[];
  const wheelCache: WheelCache={key:null,geo:null};
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([sx,sz])=>{
    const w=makeWheelMesh(c,wheelCache);
    w.position.set(sx*track/2,wheelY,sz*wheelbase/2);
    group.add(w); wheels.push(w);
  });

  // Axle assemblies (children of group; updateAxles re-poses them from the live
  // wheel transforms). Unit-length tubes along X scaled to the wheel span, with
  // diff pumpkins on driven axles counter-scaled in X so they don't stretch.
  const diffR=wr*DIFF_RADIUS_FRACTION;
  const sphereGeo=new THREE.SphereGeometry(1,18,12);
  function makeAxle(driven: boolean,boost: number){
    const g=new THREE.Group();
    const tubeGeo=new THREE.CylinderGeometry(wr*AXLE_TUBE_FRACTION,wr*AXLE_TUBE_FRACTION,1,10);
    tubeGeo.rotateZ(Math.PI/2); // unit cylinder along X, scaled to span in updateAxles
    const tube=new THREE.Mesh(tubeGeo,darkSteelMat); tube.castShadow=true; g.add(tube);
    let diff: THREE.Mesh | null=null;
    if(driven){
      diff=new THREE.Mesh(sphereGeo,darkSteelMat); diff.castShadow=true;
      diff.userData.baseRadius=diffR*boost; // pumpkin radius [m] before counter-scale
      g.add(diff);
    }
    group.add(g);
    return {g,diff};
  }
  const frontDriven=c.drive!=='rwd', rearDriven=c.drive!=='fwd';
  const axleFBuild=makeAxle(frontDriven,c.drive==='fwd'?FWD_DIFF_BOOST:1);
  const axleRBuild=makeAxle(rearDriven,1);
  const axleF=axleFBuild.g, axleR=axleRBuild.g, diffF=axleFBuild.diff, diffRMesh=axleRBuild.diff;
  axleF.position.set(0,wheelY,-wheelbase/2); axleR.position.set(0,wheelY,wheelbase/2);
  axleF.scale.x=track; axleR.scale.x=track;
  for(const d of [diffF,diffRMesh]) if(d) d.scale.set(d.userData.baseRadius/track,d.userData.baseRadius,d.userData.baseRadius);
  let driveshaft: THREE.Mesh | null=null;
  if(c.drive==='rwd'||c.drive==='awd'){
    const shaftGeo=new THREE.CylinderGeometry(wr*SHAFT_RADIUS_FRACTION,wr*SHAFT_RADIUS_FRACTION,1,10);
    shaftGeo.rotateX(Math.PI/2); // unit cylinder along Z, scaled to axle span in updateAxles
    driveshaft=new THREE.Mesh(shaftGeo,darkSteelMat); driveshaft.castShadow=true;
    driveshaft.position.set(0,wheelY,0); driveshaft.scale.set(1,1,wheelbase);
    group.add(driveshaft);
  }

  return {group, bodyG, wheels, axleF, axleR, diffF, diffR:diffRMesh, driveshaft,
          parts:{hoodPivot,trunkPivot,doorL,doorR,roofSlab,bumperF,bumperR,fenders,lower,deformables,glassMat},
          dims:{len,wid,wheelbase,track,radius:wr,cabH}};
}
// Panel-driven crumple: every pose below is an absolute function of the 0..100
// panelDamage shares (falling back to scalar damage for panel-less cars, e.g. a
// burn-out kill), so repeated calls are idempotent. Coefficients: constants block.
export function applyDamageVisual(car: Car){
  const d=car.damage/100, p=car.build.parts, b=car.build;
  const pd=car.panelDamage||null;
  const pv=(name: keyof PanelDamage)=>pd?(pd[name]||0):d*100;
  const hood=pv('hood'), rear=pv('rear'), doorL=pv('doorL'), doorR=pv('doorR'), roof=pv('roof'), nose=pv('nose');
  // Pose fraction (panelDamage 0..100 -> 0..1, curved per POSE_CURVE_EXP); detach checks below still use raw panels.
  const pf=(v: number)=>Math.pow(clamp(v/100,0,1),POSE_CURVE_EXP);
  const hoodF=pf(hood), rearF=pf(rear), doorLF=pf(doorL), doorRF=pf(doorR), roofF=pf(roof), noseF=pf(nose);
  if(p.hoodPivot) p.hoodPivot.rotation.x=hoodF*HOOD_LIFT_RAD; // pivot at cowl (rear edge): +rot.x lifts the nose edge up
  if(p.trunkPivot) p.trunkPivot.rotation.x=-rearF*TRUNK_LIFT_RAD; // pivot at front edge: -rot.x lifts the tail edge up
  const doorBaseX=b.dims.wid/2+.01;
  if(p.doorL){ p.doorL.rotation.z=doorLF*DOOR_TILT_RAD; p.doorL.position.x=-doorBaseX-doorLF*DOOR_BULGE_M; }
  if(p.doorR){ p.doorR.rotation.z=-doorRF*DOOR_TILT_RAD; p.doorR.position.x=doorBaseX+doorRF*DOOR_BULGE_M; }
  if(p.roofSlab){ p.roofSlab.rotation.z=roofF*ROOF_TILT_RAD*(car.crumpleSide||1); p.roofSlab.position.y=b.dims.cabH*.92+.44-roofF*ROOF_DROP_M; }
  if(p.bumperF) p.bumperF.position.z=-(b.dims.len/2+.1)+noseF*BUMPER_SLIDE_M;
  if(p.bumperR) p.bumperR.position.z=(b.dims.len/2+.1)-rearF*BUMPER_SLIDE_M;
  if(p.fenders){
    const fx=b.dims.wid*.46-.025; // matches flare build x (sideX-.025)
    // Rear fenders have no dedicated panel keys in damage.ts; they ride the rear panel.
    const fdefs: [string, keyof PanelDamage, number][]=[['FL','fenderFL',-1],['FR','fenderFR',1],['RL','rear',-1],['RR','rear',1]];
    for(const [key,panel,sx] of fdefs){ const f=p.fenders[key]; if(f) f.position.x=sx*fx-sx*pf(pv(panel))*FENDER_SLIDE_M; }
  }
  // Detachment (idempotent here; damage.ts fires the debris burst on the crossing):
  // panels only ever grow, so a hidden part stays hidden.
  if(p.bumperF) p.bumperF.visible=nose<DETACH_BUMPER_PANEL;
  if(p.bumperR) p.bumperR.visible=rear<DETACH_BUMPER_PANEL;
  if(p.doorL) p.doorL.visible=doorL<DETACH_DOOR_PANEL;
  if(p.doorR) p.doorR.visible=doorR<DETACH_DOOR_PANEL;
  b.bodyG.scale.set(1,1,1); // no uniform squash: crumple comes from panels + vertex dents
  b.bodyG.position.y=-Math.pow(clamp(d,0,1),POSE_CURVE_EXP)*BODY_DROP_M;
  // Wheels keep physics transforms (position/quaternion are overwritten every frame),
  // but scale is ours alone: wheel-local X is the axle, so (1,s,s) shrinks the radial
  // plane only = bent-rim / flat-tire illusion that rotates with the wheel.
  const wheelPanels: (keyof PanelDamage)[]=['wheelFL','wheelFR','wheelRL','wheelRR'];
  if(b.wheels) for(let i=0;i<b.wheels.length;i++){
    const w=b.wheels[i]; if(!w) continue;
    const flat=car.tires&&car.tires[i]<FLAT_TIRE_CONDITION?1:0; // flat tire = full deficit on its own
    const s=1-WHEEL_DEFLATE*Math.pow(clamp(Math.max(pv(wheelPanels[i])/100,flat),0,1),POSE_CURVE_EXP);
    w.scale.set(1,s,s);
  }
  if(p.glassMat){
    const stress=pf(Math.max(roof,hood));
    p.glassMat.opacity=1-GLASS_OPACITY_LOSS*stress;
    p.glassMat.color.lerpColors(GLASS_BASE_COLOR,GLASS_PALE_COLOR,GLASS_WHITEN*stress);
  }
}

// Module temps for deformCar (no per-hit allocation in the vertex loop).
const _impWorld=new THREE.Vector3(), _impLocal=new THREE.Vector3(), _nLocal=new THREE.Vector3();
const _qGroup=new THREE.Quaternion(), _qMesh=new THREE.Quaternion();
// Energy-driven cumulative denting for the last recorded impact (victim-local
// point/normal/magnitude stored by damage.ts). Depth solves
//   depth = E / (YIELD * panelThickness * contactArea),  A = pi*R^2,  R = K*sqrt(depth*len)
// => depth = sqrt(E / (YIELD * t * pi * K^2 * len)), clamped to maxDent; R is then
// clamped for locality. Vertices within R are pushed along -normalLocal with a
// cosine falloff, ADDING to a persistent per-vertex offset from basePos (so repeat
// hits deepen rather than reset), capped in total length. Normals are recomputed
// once per touched geometry. Called only on accepted hits (see damage.ts).
export function deformCar(car: Car){
  if(!car?.build?.parts?.deformables||!car.lastImpactPoint||!car.lastImpactNormal) return;
  const impact=car.lastImpactMag||0;
  if(impact<DEFORM_MIN_SPEED_MS) return;
  const dims=car.build.dims;
  const victimMass=car.stats?.physicsMass||150;
  const attackerMass=car.lastAttacker?.stats?.physicsMass;
  const reducedMass=attackerMass?(victimMass*attackerMass)/(victimMass+attackerMass):victimMass; // wall = infinite mass
  const energy=0.5*reducedMass*impact*impact; // game-joules (physicsMass is kg/10)
  const maxDent=MAX_DENT_FRACTION*Math.min(dims.len,dims.wid);
  const panelThickness=SHEET_PER_HALF_WIDTH*(dims.wid/2);
  let depth=Math.sqrt(energy/(STEEL_YIELD*panelThickness*Math.PI*DENT_SPREAD_K*DENT_SPREAD_K*dims.len));
  depth=clamp(depth,0,maxDent);
  if(!(depth>0)) return;
  const R=clamp(DENT_SPREAD_K*Math.sqrt(depth*dims.len),DENT_RADIUS_MIN_M,DENT_RADIUS_MAX_M);
  car.lastDentDepth=depth; car.lastDentRadius=R;
  // Agent determinism seam: zero the visual body-feel pitch/roll around the
  // world-transform reads below, so persistent dent offsets key off the
  // physics body frame, not wall-clock feel state (feel differs between
  // captured and capture:false training runs). Live dent placement shifts
  // by at most the ±0.045 rad feel pose.
  const bg=car.build.bodyG, feelX=bg.rotation.x, feelZ=bg.rotation.z;
  bg.rotation.x=0; bg.rotation.z=0;
  try{
  car.group.updateMatrixWorld(true);
  car.group.getWorldQuaternion(_qGroup);
  car.group.localToWorld(_impWorld.copy(car.lastImpactPoint));
  const cap=CUMULATIVE_DENT_CAP*maxDent, cap2=cap*cap, r2=R*R;
  let moved=0;
  for(const mesh of car.build.parts.deformables){
    if(moved>=DENT_MAX_VERTS_PER_HIT) break;
    const geo=mesh.geometry, base=mesh.userData.basePos, off=mesh.userData.dentOff;
    if(!base||!off) continue;
    mesh.getWorldQuaternion(_qMesh);
    mesh.worldToLocal(_impLocal.copy(_impWorld));
    const bs=geo.boundingSphere;
    if(bs){ // cheap reject: impact sphere vs build-time bounding sphere, in mesh-local space
      const dx=bs.center.x-_impLocal.x, dy=bs.center.y-_impLocal.y, dz=bs.center.z-_impLocal.z;
      const lim=bs.radius+R+maxDent;
      if(dx*dx+dy*dy+dz*dz>lim*lim) continue;
    }
    // Normal: group-local -> world (group quaternion) -> mesh-local (inverse mesh quaternion).
    // Mesh/group transforms here are rotations+translations only (no shear), so this is exact.
    _nLocal.copy(car.lastImpactNormal).applyQuaternion(_qGroup).applyQuaternion(_qMesh.invert());
    const nx=_nLocal.x, ny=_nLocal.y, nz=_nLocal.z;
    const ix=_impLocal.x, iy=_impLocal.y, iz=_impLocal.z;
    const pos=geo.attributes.position, arr=pos.array;
    let touched=false;
    for(let j=0;j<arr.length;j+=3){
      const dx=base[j]-ix, dy=base[j+1]-iy, dz=base[j+2]-iz;
      const d2=dx*dx+dy*dy+dz*dz;
      if(d2>=r2) continue;
      const w=0.5*(1+Math.cos(Math.PI*Math.sqrt(d2)/R));
      const amt=-depth*w;
      let ox=off[j]+nx*amt, oy=off[j+1]+ny*amt, oz=off[j+2]+nz*amt;
      const l2=ox*ox+oy*oy+oz*oz;
      if(l2>cap2){ const s=cap/Math.sqrt(l2); ox*=s; oy*=s; oz*=s; }
      off[j]=ox; off[j+1]=oy; off[j+2]=oz;
      arr[j]=base[j]+ox; arr[j+1]=base[j+1]+oy; arr[j+2]=base[j+2]+oz;
      touched=true;
      if(++moved>=DENT_MAX_VERTS_PER_HIT) break;
    }
    if(touched){ pos.needsUpdate=true; geo.computeVertexNormals(); }
  }
  } finally {
    bg.rotation.x=feelX; bg.rotation.z=feelZ;
  }
}

const _axleLocal=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
const _qInv=new THREE.Quaternion();
function placeAxle(axle: THREE.Group,diff: THREE.Object3D | null,a: THREE.Vector3,b: THREE.Vector3){
  axle.position.set((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
  const dx=b.x-a.x, dy=b.y-a.y, dz=b.z-a.z;
  const len=Math.hypot(dx,dy,dz)||1;
  axle.scale.set(len,1,1);
  if(diff){ const r=diff.userData.baseRadius||0; diff.scale.set(r/len,r,r); }
}
// Re-poses both axle tubes (+diffs) and the driveshaft from the live wheel
// transforms, in car-group local space. Called per frame from syncCarMesh;
// in the garage the build-time pose (track span, wheelbase) stands instead.
export function updateAxles(car: Car){
  const b=car?.build;
  if(!b||!b.axleF||!b.axleR||!car.wheels||!car.group||!car.vehicle) return;
  // Wheel meshes are parented to the identity carRoot and the group scale is
  // always 1, so a wheel's world position is exactly its vehicle worldTransform
  // (already copied onto the wheel mesh in syncCarMesh). Group-local coords are
  // therefore the inverse group rotation about the group position — the same
  // result as getWorldPosition+worldToLocal, without forcing a full-subtree
  // updateMatrixWorld and four matrix inverses on every step (the bulk-stepping
  // hot path). Rotations+translations only, so this is exact.
  _qInv.copy(car.group.quaternion).invert();
  const gp=car.group.position;
  for(let i=0;i<4;i++){
    const wp=car.vehicle.wheelInfos[i]!.worldTransform.position;
    _axleLocal[i]!.set(wp.x-gp.x,wp.y-gp.y,wp.z-gp.z).applyQuaternion(_qInv);
  }
  placeAxle(b.axleF,b.diffF,_axleLocal[0],_axleLocal[1]);
  placeAxle(b.axleR,b.diffR,_axleLocal[2],_axleLocal[3]);
  if(b.driveshaft){
    const f=b.axleF.position, r=b.axleR.position;
    const dx=r.x-f.x, dy=r.y-f.y, dz=r.z-f.z;
    b.driveshaft.position.set((f.x+r.x)/2,(f.y+r.y)/2,(f.z+r.z)/2);
    b.driveshaft.rotation.set(0,Math.atan2(dx,dz),0); // yaw only: both axles sit at ~wheel height
    b.driveshaft.scale.set(1,1,Math.hypot(dx,dy,dz)||1);
  }
}
