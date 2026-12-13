import * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import { clamp, rand } from '../core/utils';
import { S } from '../core/state';
import { applyDamageVisual, deformCar, DETACH_BUMPER_PANEL, DETACH_DOOR_PANEL, DEFORM_MIN_SPEED_MS } from '../three/carMesh';
import { spawnSparks, spawnDebris, spawnDust, forEachLiveDebris, kickDebris } from '../three/particles';
import { playCrunch, playThud, playGlass, playHorn, playCheer, playImpactSound } from '../audio/audioEngine';
import { recordContact } from './collisionCapture';
import { showPopup, addFeed, flashDamage } from '../ui/hud';
import type { Car, PanelDamage } from '../core/types';
export interface CollideEventLike {
  body: CANNON.Body;
  contact: CANNON.ContactEquation;
}
const _cp=new THREE.Vector3(), _wv=new THREE.Vector3(), _vl=new THREE.Vector3(), _al=new THREE.Vector3(), _nl=new THREE.Vector3(), _nq=new THREE.Quaternion(), _dp=new THREE.Vector3(), _fwd=new THREE.Vector3();
const _wheelPos=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
// Wall-clock pair cooldown for non-racing modes only (see handleCollision).
const wallHitAt=new Map<string,number>();
// Per-car scoring-juice state (WeakMaps only — no new Car fields; new race = new Car objects).
const comboChains=new WeakMap<Car,{chain:number,lastAt:number}>();
const airTimes=new WeakMap<Car,number>();
const driftEpisodes=new WeakMap<Car,{duration:number,awarded:number}>();
// Per-car cumulative RL reward accounting (pure observer: human points/scrap
// unchanged). dealt = damage actually inflicted on victims, taken = damage
// actually taken (collision victim delta, attacker recoil, debris, bleed, and
// the killCar set-to-100 delta — every car.damage writer, so taken reconciles
// to car.damage), kosCredit credits the killer in killCar. WeakMap: new race
// = new Car objects.
const rewardStates=new WeakMap<Car,{dealt:number,taken:number,kosCredit:number}>();
// Style (airtime/drift) points: still in car.points (boost/standings), but
// tracked separately so they cannot mint scrap (capped at 300 counted).
const stylePts=new WeakMap<Car,number>();
export function getStylePoints(car: Car): number{
  return Math.min(stylePts.get(car)||0,300);
}
function addStylePoints(car: Car,pts: number): void{
  stylePts.set(car,(stylePts.get(car)||0)+pts);
}
function rewardState(car: Car): {dealt:number,taken:number,kosCredit:number}{
  let s=rewardStates.get(car);
  if(!s){ s={dealt:0,taken:0,kosCredit:0}; rewardStates.set(car,s); }
  return s;
}
export function getRewardState(car: Car): {total:number,dealt:number,taken:number,kos:number}{
  const s=rewardStates.get(car);
  const dealt=s?s.dealt:0, taken=s?s.taken:0, kos=s?s.kosCredit:0;
  return {total:dealt-taken+25*kos, dealt, taken, kos};
}
// Stereo pan from a world position relative to the player car's heading (close
// enough for chase/orbit cameras, and damage.ts has no camera reference); 0
// when there is no player car or the position coincides with it.
function panTowardPlayer(pos: THREE.Vector3): number{
  if(!S.playerCar) return 0;
  const dx=pos.x-S.playerCar.group.position.x, dz=pos.z-S.playerCar.group.position.z, dl=Math.hypot(dx,dz);
  if(dl<=0.01) return 0;
  _nl.set(1,0,0).applyQuaternion(S.playerCar.group.quaternion);
  return clamp((dx*_nl.x+dz*_nl.z)/dl,-1,1);
}
// Panel damage sits ON TOP of scalar car.damage (death/HUD/fire pacing unchanged);
// lazily built on first qualifying hit, so untouched cars keep panelDamage=null.
function ensurePanelDamage(car: Car): PanelDamage{
  if(!car.panelDamage) car.panelDamage={nose:0,hood:0,fenderFL:0,fenderFR:0,doorL:0,doorR:0,roof:0,rear:0,wheelFL:0,wheelFR:0,wheelRL:0,wheelRR:0};
  return car.panelDamage;
}
function applyPanelDamage(car: Car,local: THREE.Vector3,dmg: number): void{
  if(!(dmg>0)||!local) return;
  const p=ensurePanelDamage(car), d=car.build.dims;
  const low=Math.abs(local.y)<.45, high=local.y>.25; // roof gated to top-edge contacts (local.y > .25); wheels gated to |local.y| < .45 (chassis half-height .34 m, so usually true)
  // [name,x,z,radius]; front=-Z, left=-X, centres from build.dims.
  const panels: Array<[keyof PanelDamage,number,number,number]>=[
    ['nose',0,-d.len/2,1.5],['hood',0,-d.len*.28,1.6],
    ['fenderFL',-d.wid/2,-d.wheelbase/2,1.3],['fenderFR',d.wid/2,-d.wheelbase/2,1.3],
    ['doorL',-d.wid/2,0,1.5],['doorR',d.wid/2,0,1.5],
    ['roof',0,0,1.4],['rear',0,d.len/2,1.5],
    ['wheelFL',-d.track/2,-d.wheelbase/2,1.2],['wheelFR',d.track/2,-d.wheelbase/2,1.2],
    ['wheelRL',-d.track/2,d.wheelbase/2,1.2],['wheelRR',d.track/2,d.wheelbase/2,1.2],
  ];
  const ws: number[]=new Array(panels.length); let maxW=0,bestI=-1,bestD=Infinity;
  for(let i=0;i<panels.length;i++){
    const [name,cx,cz,r]=panels[i];
    const gated=(name==='roof'&&!high)||(name.startsWith('wheel')&&!low);
    const dist=Math.hypot(local.x-cx,local.z-cz);
    ws[i]=gated?0:Math.max(0,1-dist/r);
    if(!gated&&dist<bestD){bestD=dist;bestI=i;}
    if(ws[i]>maxW)maxW=ws[i];
  }
  if(maxW<=0){ if(bestI<0)return; ws[bestI]=1; maxW=1; } // outside every falloff: nearest eligible panel takes it
  for(let i=0;i<panels.length;i++) if(ws[i]>0) p[panels[i][0]]=clamp(p[panels[i][0]]+dmg*(ws[i]/maxW),0,100);
}
// Detachment burst: fires once when a panel crosses its retention threshold
// (DETACH_BUMPER_PANEL / DETACH_DOOR_PANEL on the 0..100 panelDamage scale, see
// carMesh constants) between the pre-hit snapshot (prevPanels, null before the
// first hit) and now. Hiding the part itself is idempotent in applyDamageVisual;
// this only adds the debris burst, sized by the part's own span (userData.partSpan
// set at build, falls back to width). Wheels never detach here: physics owns
// their transforms (bend/deflate only).
function checkDetachments(car: Car,prevPanels: PanelDamage | null,impact: number): void{
  const parts=car.build?.parts; if(!parts||!car.panelDamage) return;
  if(!car._detached) car._detached=new Set();
  const pd=car.panelDamage;
  const defs: Array<[string,keyof PanelDamage,THREE.Object3D | null,number]>=[['bumperF','nose',parts.bumperF,DETACH_BUMPER_PANEL],['bumperR','rear',parts.bumperR,DETACH_BUMPER_PANEL],['doorL','doorL',parts.doorL,DETACH_DOOR_PANEL],['doorR','doorR',parts.doorR,DETACH_DOOR_PANEL]];
  for(const [key,panel,part,threshold] of defs){
    if(!part||car._detached.has(key)) continue;
    const was=prevPanels?(prevPanels[panel]||0):0;
    if(pd[panel]>=threshold&&was<threshold){
      car._detached.add(key); part.visible=false;
      // Agent determinism seam: debris spawn point keys off the physics body
      // frame, not the wall-clock body-feel pitch/roll in bodyG's rotation.
      const bg=car.build.bodyG, feelX=bg.rotation.x, feelZ=bg.rotation.z;
      bg.rotation.x=0; bg.rotation.z=0;
      part.getWorldPosition(_dp);
      bg.rotation.x=feelX; bg.rotation.z=feelZ;
      const span: number=part.userData.partSpan||car.build.dims.wid;
      spawnDebris(_dp,clamp(Math.round(span),1,3),3+impact*.4);
    }
  }
}
// Broken parts on the track are soft, not solid: a chunk yields (kicked aside
// and folded flat) when a car runs over it. At speed the sharp edge still bites
// — mostly tyre damage, a little body/panel damage — once per chunk, with a
// per-car cooldown so parking on debris cannot farm damage. No cannon bodies.
export function updateDebrisInteractions(cars: Car[]): void{
  if(S.mode!=='racing') return;
  for(const car of cars){
    if(!car.alive) continue;
    const vel=car.body.velocity, speed=Math.hypot(vel.x,vel.z);
    if(speed<2.5) continue;
    const dims=car.build.dims;
    const spots=[[-dims.track/2,-dims.wheelbase/2],[dims.track/2,-dims.wheelbase/2],[-dims.track/2,dims.wheelbase/2],[dims.track/2,dims.wheelbase/2]];
    for(let i=0;i<4;i++) _wheelPos[i].set(spots[i][0],0,spots[i][1]), car.group.localToWorld(_wheelPos[i]);
    forEachLiveDebris(d=>{
      if(d.hit) return;
      const p=d.mesh.position;
      const cdx=p.x-car.group.position.x, cdz=p.z-car.group.position.z;
      if(cdx*cdx+cdz*cdz>10) return; // 3.2 m cheap reject
      let bestI=-1,bestD=.49; // 0.7 m trigger radius around a wheel centre
      for(let i=0;i<4;i++){
        const dx=p.x-_wheelPos[i].x, dz=p.z-_wheelPos[i].z, dd=dx*dx+dz*dz;
        if(dd<bestD){ bestD=dd; bestI=i; }
      }
      if(bestI<0) return;
      kickDebris(d,vel.x*.35,rand(.4,1.0),vel.z*.35);
      spawnDust(p,vel.x*.2,vel.z*.2,2);
      if(speed<4||S.raceTime<(car._debrisReadyAt||0)) return;
      car._debrisReadyAt=S.raceTime+.9;
      const tireDmg=clamp(1.2+speed*.45,0,9)/(car.stats.tireDur||1);
      car.tires[bestI]=clamp(car.tires[bestI]-tireDmg,0,100);
      const bodyDmg=clamp(speed*.18,0,2.5);
      const debrisDamageBefore=car.damage;
      car.damage=clamp(car.damage+bodyDmg,0,100);
      const debrisDelta=clamp(car.damage-debrisDamageBefore,0,100);
      if(debrisDelta>0) rewardState(car).taken+=debrisDelta;
      const prevPanels=car.panelDamage?{...car.panelDamage}:null;
      _vl.set(spots[bestI][0],0,spots[bestI][1]);
      applyPanelDamage(car,_vl,bodyDmg*2+1.5);
      applyDamageVisual(car);
      checkDetachments(car,prevPanels,speed);
      const pd=S.playerCar?p.distanceTo(S.playerCar.group.position):30;
      playThud(clamp(speed/16,0,1)*clamp(1.15-pd/75,.12,1),pd,panTowardPlayer(p));
      if(car.isPlayer) S.shake=Math.min(.7,S.shake+.05);
      if(car.alive&&car.damage>=100){
        const debrisKiller=car.lastAttacker&&car.lastAttacker!==car&&(S.raceTime-car.lastHitAt<=5)?car.lastAttacker:null;
        killCar(car,debrisKiller);
      }
    });
  }
}
export function handleCollision(car: Car,e: CollideEventLike): void{
  const impact=Math.abs(e.contact.getImpactVelocityAlongNormal());
  if(impact<1.7) return; // threshold first, so taps don't burn the pair cooldown
  const other=e.body;
  const otherCar=((other as unknown as { userData?: { car?: Car } }).userData?.car)||null;
  const key=otherCar?Math.min(car.id,otherCar.id)+':'+Math.max(car.id,otherCar.id):car.id+':'+other.id;
  // Cooldown keys on sim time (S.raceTime, seconds), not wall clock: at low fps
  // or timeScale>1 a 150 ms wall window can expire within ~0.1 sim-seconds and
  // let the same pair double-dip. Undefined = never hit (raceTime starts at 0).
  // Outside racing raceTime is frozen, so the sparks/sound-only path keeps a
  // separate wall-clock throttle instead of never expiring.
  if(S.mode==='racing'){
    const lastHit=S.hitCooldowns.get(key);
    if(lastHit!==undefined&&S.raceTime-lastHit<0.15) return;
    S.hitCooldowns.set(key,S.raceTime);
  } else {
    const nowS=performance.now()/1000;
    const lastWall=wallHitAt.get(key);
    if(lastWall!==undefined&&nowS-lastWall<0.15) return;
    wallHitAt.set(key,nowS);
    if(wallHitAt.size>512) wallHitAt.clear();
  }
  const c=e.contact;
  let px: number,py: number,pz: number;
  if(c.bi===car.body){ px=car.body.position.x+c.ri.x; py=car.body.position.y+c.ri.y; pz=car.body.position.z+c.ri.z; }
  else { px=car.body.position.x+c.rj.x; py=car.body.position.y+c.rj.y; pz=car.body.position.z+c.rj.z; }
  _cp.set(px,py,pz);
  recordContact(car,otherCar,c,c.bi===car.body);

  if(S.mode!=='racing'){ // slow-mo aftermath: sparks/sound only, no post-payout scoring
    const pd=S.playerCar?_cp.distanceTo(S.playerCar.group.position):30;
    spawnSparks(_cp,clamp(Math.round(impact*2.2),5,40),4+impact*.55);
    (otherCar?playCrunch:playThud)(clamp(impact/15,0,1)*clamp(1.15-pd/75,.12,1),pd,panTowardPlayer(_cp));
    return;
  }

  // cannon emits collide on BOTH bodies and the pair cooldown keeps only the
  // first event, so choose striker/victim by approach velocity, not dispatch order.
  let victim=car, attacker=otherCar;
  if(otherCar){
    const dx=otherCar.group.position.x-car.group.position.x;
    const dz=otherCar.group.position.z-car.group.position.z;
    const len=Math.hypot(dx,dz)||1;
    const appCar=(car.body.velocity.x*dx+car.body.velocity.z*dz)/len;
    const appOther=-(otherCar.body.velocity.x*dx+otherCar.body.velocity.z*dz)/len;
    if(appOther>appCar){ victim=car; attacker=otherCar; }
    else { victim=otherCar; attacker=car; }
  }
  const victimLocal=victim.group.worldToLocal(_vl.copy(_cp));
  let mult=1, label='', attackerLocal: THREE.Vector3 | null=null;
  if(attacker){
    attackerLocal=attacker.group.worldToLocal(_al.copy(_cp));
    const alen=attacker.build.dims.len;
    if(attackerLocal.z<-alen*.26){ mult*=1.35; label='Front hit'; }
    else if(attackerLocal.z>alen*.26){ mult*=1.2; label='Reverse hit'; }
    if(Math.abs(victimLocal.x)>victim.build.dims.wid*.4 && Math.abs(attackerLocal.z)<alen*.26){ mult*=1.3; if(!label) label='Side hit'; }
    mult*= (attackerLocal.z<-alen*.26)? attacker.stats.frontDmg : (attackerLocal.z>alen*.26? attacker.stats.rearDmg : 1.05);
  } else mult*=.45;

  const vlen=victim.build.dims.len;
  const lastHitZone=victimLocal.z<-vlen*.24 ? 'front' : victimLocal.z>vlen*.24 ? 'rear' : 'side';
  victim.lastHitZone=lastHitZone;
  // Exact impact record for later deformation: victim-local point/normal (both cloned -
  // the temps are reused next hit) plus magnitude. ni points out of bi, so the victim's
  // outward surface normal is +ni when victim is bi, else -ni (same ri/rj split as the point above).
  victim.lastImpactPoint=victimLocal.clone();
  const ns=(victim.body===c.bi)?1:-1;
  _nq.copy(victim.group.quaternion).invert();
  victim.lastImpactNormal=_nl.set(c.ni.x*ns,c.ni.y*ns,c.ni.z*ns).applyQuaternion(_nq).normalize().clone();
  victim.lastImpactMag=impact;
  victim.lastAttacker=attacker; // deformCar reads this for reduced mass (null = wall hit)
  // dmg grows as impact^1.5 (base capped at 40, binds at ~21.5 m/s so routine
  // high-speed hits keep scaling with KE); mass ratio is sqrt-clamped (.78-1.3).
  const massF=attacker ? clamp(Math.sqrt((attacker.stats.physicsMass||150)/(victim.stats.physicsMass||150)),.78,1.3) : 1;
  const victimArmorF=clamp(1.18 - victim.stats.armor/170,.52,1.05);
  let dmg=Math.min(.4*impact**1.5,40)*mult*victimArmorF*(victim.stats.prot||1)*massF*(lastHitZone==='rear'?.85:1);
  if(!victim.alive) dmg*=.25;
  const victimDamageBefore=victim.damage;
  victim.damage=clamp(victim.damage+dmg,0,100);
  const dealtDelta=clamp(victim.damage-victimDamageBefore,0,100);
  if(dealtDelta>0){
    rewardState(victim).taken+=dealtDelta;
    if(attacker) rewardState(attacker).dealt+=dealtDelta;
  }
  victim.engineCond=clamp(victim.engineCond-dmg*(lastHitZone==='front'?1.25:lastHitZone==='rear'?.45:.55),0,100);
  const wb=victim.build.dims;
  let bestI=0,bestD=1e9;
  for(let i=0;i<4;i++){
    const wx=(i&1?wb.track/2:-wb.track/2), wz=(i&2?wb.wheelbase/2:-wb.wheelbase/2);
    const d=(wx-victimLocal.x)**2+(wz-victimLocal.z)**2;
    if(d<bestD){bestD=d;bestI=i;}
  }
  // /tireDur keeps fragile wide tires (.65) ahead of tough knobby (1.1); side hits tear tires hardest.
  if(bestD<1.7) victim.tires[bestI]=clamp(victim.tires[bestI]-dmg*(lastHitZone==='side'?2.2:1.5)/(victim.stats.tireDur||1),0,100);
  victim.crumpleSide=victimLocal.x>=0?1:-1;
  const prevVictimPanels=victim.panelDamage?{...victim.panelDamage}:null;
  applyPanelDamage(victim,victimLocal,dmg);
  applyDamageVisual(victim);
  if(impact>=DEFORM_MIN_SPEED_MS) deformCar(victim);
  checkDetachments(victim,prevVictimPanels,impact);
  if(attacker && attacker.alive && victim.alive){
    victim.lastAttacker=attacker; victim.lastHitAt=S.raceTime;
    // Combo chain: scoring hits within 4.0 sim-s of this attacker's last one build
    // the multiplier (chain 2 = x1.5, 3 = x2, 4 = x2.5, capped at x3); timeout only resets.
    const prevCombo=comboChains.get(attacker);
    const chain=prevCombo&&S.raceTime>=prevCombo.lastAt&&(S.raceTime-prevCombo.lastAt)<=4.0?prevCombo.chain+1:1;
    comboChains.set(attacker,{chain,lastAt:S.raceTime});
    const comboMult=Math.min(1+0.5*(chain-1),3);
    const pts=Math.round((dealtDelta*9*(label?1.5:1)+impact*4)*comboMult);
    attacker.points+=pts;
    attacker.boost=clamp(attacker.boost+pts/45,0,100);
    const recoilDamageBefore=attacker.damage;
    attacker.damage=clamp(attacker.damage+dmg*.2,0,100);
    const recoilDelta=clamp(attacker.damage-recoilDamageBefore,0,100);
    if(recoilDelta>0) rewardState(attacker).taken+=recoilDelta;
    const prevAttackerPanels=attacker.panelDamage?{...attacker.panelDamage}:null;
    if(attackerLocal) applyPanelDamage(attacker,attackerLocal,dmg*.2);
    applyDamageVisual(attacker);
    checkDetachments(attacker,prevAttackerPanels,impact);
    if(attacker.isPlayer && pts>=45){
      showPopup('+'+pts+(label?'  '+label:'')+(chain>=2?'  x'+(comboMult%1?comboMult:comboMult.toFixed(0))+' COMBO':''),'');
      if(label==='Front hit') playCheer(false);
    }
    if(victim.isPlayer && dmg>7) flashDamage(Math.min(1,dmg/16));
  }
  const pDist=S.cars.length&&S.playerCar? _cp.distanceTo(S.playerCar.group.position):30;
  spawnSparks(_cp,clamp(Math.round(impact*2.2),5,40),4+impact*.55);
  if(impact>4.5) spawnDebris(_cp,clamp(Math.round(impact*.9),2,12),3+impact*.4);
  spawnDust(_cp,0,0,impact>6?4:1);
  const pan=panTowardPlayer(_cp);
  playImpactSound(clamp(impact/15,0,1)*clamp(1.15-pDist/75,.12,1),pDist,pan,attacker?lastHitZone:null);
  if(attacker&&impact>7&&(lastHitZone==='front'||(victim.panelDamage?.roof||0)>20)) playGlass(clamp(impact/14,0,1)*clamp(1.15-pDist/75,.12,1),pDist,pan);
  if(victim.isPlayer||(attacker&&attacker.isPlayer)) S.shake=Math.min(.7,S.shake+impact*.028);
  if(victim.alive && victim.damage>=100) killCar(victim,attacker);
  if(attacker&&attacker.alive&&attacker.damage>=100) killCar(attacker,victim===attacker?null:victim);
}

export function killCar(car: Car,killer: Car | null): void{
  if(car.dead) return;
  car.alive=false; car.dead=true; car.deadAt=S.raceTime;
  const damageBeforeKill=car.damage;
  car.damage=100;
  const killDelta=clamp(car.damage-damageBeforeKill,0,100);
  if(killDelta>0) rewardState(car).taken+=killDelta;
  applyDamageVisual(car);
  const p=car.group.position.clone(); p.y+=.6;
  spawnSparks(p,killer&&killer.isPlayer?110:70,11); spawnDebris(p,16,7); spawnDust(p,0,0,10);
  if(killer&&killer!==car&&killer.alive) rewardState(killer).kosCredit+=1;
  if(killer&&killer!==car&&killer.alive){
    killer.kos++; killer.points+=500; killer.boost=clamp(killer.boost+35,0,100);
    if(killer.isPlayer){ showPopup('Knockout +500','Car disabled: '+car.name); playCheer(true); }
  }
  addFeed('Car disabled: '+car.name,car.isPlayer?'bad':'');
  if(car.isPlayer) showPopup('You are wrecked.','Your car is disabled.');
  // Kill sounds follow the same distance scaling as other hits, so a far-side
  // knockout does not blare at full volume next to the player.
  let kv=1,kd=0,kpan=0;
  if(S.playerCar&&car!==S.playerCar){
    kd=car.group.position.distanceTo(S.playerCar.group.position);
    kv=clamp(1.15-kd/75,.12,1);
    kpan=panTowardPlayer(car.group.position);
  }
  playCrunch(kv,kd,kpan); playHorn();
  if(car.isPlayer||(killer&&killer.isPlayer)) S.shake=Math.min(.7,S.shake+.3);
  S.shake=Math.min(1,S.shake+.4);
}

export function updateDamageFx(car: Car, dt: number, elapsed: number): void{
  const t = elapsed*3 + car.id;
  if(car.alive && (car.damage>82 || car.engineCond<6)){
    car.engineCond = clamp(car.engineCond - dt*2.4, 0, 100);
    const bleedDamageBefore=car.damage;
    car.damage = clamp(car.damage + dt*1.1, 0, 100);
    const bleedDelta=clamp(car.damage-bleedDamageBefore,0,100);
    if(bleedDelta>0) rewardState(car).taken+=bleedDelta;
    if(Math.random() < dt*9){ car.group.localToWorld(_wv.set(rand(-.4,.4),.7,-car.build.dims.len*.3)); spawnSparks(_wv,4,2.2); }
    if(car.damage>=100){
      const recent=car.lastAttacker&&car.lastAttacker.alive&&(S.raceTime-car.lastHitAt<5)?car.lastAttacker:null;
      killCar(car, recent);
    }
  }
  const smokeAmt = clamp(((car.damage-42)/58) + ((100-car.engineCond)/100)*.45, 0, 1);
  car.smoke.material.opacity = smokeAmt*.5 + Math.sin(t)*.06*smokeAmt;
  const ss = .8 + smokeAmt*1.9 + Math.sin(t*.7)*.14;
  car.smoke.scale.set(ss, ss, 1);
  car.smoke.position.y = .62 + Math.sin(t*.5)*.05;
  const fireAmt = car.dead ? 1 : clamp((car.damage-78)/22, 0, 1);
  car.fire.material.opacity = fireAmt*(.5 + Math.sin(t*2.7)*.2);
  const fs = .9 + fireAmt*1.7 + Math.sin(t*3.1)*.2;
  car.fire.scale.set(fs, fs*.8, 1);
  // Airtime + drift bonuses (racing only, alive cars only; dt is sim seconds).
  if(S.mode==='racing'&&car.alive){
    const airPrev=airTimes.get(car)||0;
    if(car.vehicle.numWheelsOnGround===0){
      airTimes.set(car,airPrev+dt);
    } else if(airPrev>0){
      airTimes.set(car,0);
      if(airPrev>=0.7){
        const pts=Math.round(airPrev*45);
        car.points+=pts; addStylePoints(car,pts); car.boost=clamp(car.boost+pts/45,0,100);
        if(car.isPlayer){ showPopup('Air time +'+pts,''); if(airPrev>=1.2) playCheer(false); }
      }
    }
    let drift=driftEpisodes.get(car);
    if(!drift){ drift={duration:0,awarded:0}; driftEpisodes.set(car,drift); }
    const vx=car.body.velocity.x, vz=car.body.velocity.z, spd=Math.hypot(vx,vz);
    if(spd<5){
      drift.duration=0; drift.awarded=0;
    } else if(spd>8){
      _fwd.set(0,0,-1).applyQuaternion(car.group.quaternion); // car forward (-Z), no vehicles.ts import (import cycle)
      const fl=Math.hypot(_fwd.x,_fwd.z);
      if(fl>.01){
        const cos=(_fwd.x/fl*vx+_fwd.z/fl*vz)/spd;
        const slipDeg=Math.acos(clamp(cos,-1,1))*180/Math.PI;
        if(slipDeg>18){ // literal slip angle (0-180deg): spins/slides count too, per arcade spec
          drift.duration+=dt;
          if(drift.duration>=0.8){ // +25 at 0.8s, then +25 per additional full second of this episode
            const due=1+Math.floor((drift.duration-0.8)/1.0);
            while(drift.awarded<due){
              drift.awarded++; car.points+=25; addStylePoints(car,25); car.boost=clamp(car.boost+25/45,0,100);
              if(car.isPlayer) showPopup('Drift +25','');
            }
          }
        } else if(slipDeg<12){ drift.duration=0; drift.awarded=0; } // 12-18deg: hold episode, don't accumulate
      }
    } // speed 5-8: hold episode without accumulating
  }
}
