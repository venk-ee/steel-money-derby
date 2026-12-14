import * as THREE from 'three';
import { clamp, rand, V3 } from '../core/utils';
import { ARENA } from '../core/parts';
import { S } from '../core/state';
import { applyDrive, frontVector } from '../physics/vehicles';
import { killCar } from '../physics/damage';
import type { Car } from '../core/types';
const _lv = new THREE.Vector3(), _fv = new THREE.Vector3(), _desired = new THREE.Vector3(),
  _toT = new THREE.Vector3(), _tf = new THREE.Vector3(), _tr = new THREE.Vector3(),
  _corner = new THREE.Vector3(), _centre = new THREE.Vector3(); // _centre stays (0,0,0)
const UP = V3(0,1,0);
// Control constants; derivations in NPC_AI_RESEARCH.md.
const GRAVITY=9.81; // m/s². Friction-limit formulas: stopping distance v²/(2μg), lateral accel a=v²κ (§3)
const FRICTION_REF=7; // stats.friction is ~3.5–9.3 (tire 4.2–7.2 × grip × handling; parts.ts/stats.ts), so μ = friction/7 ≈ 0.5–1.3
const FRICTION_UTIL=.85; // share of μg budgeted to cornering/braking; margin for damage steer-pull and contact forces in applyDrive
const STEER_REF=.55; // rad. Near the low-speed end of applyDrive's maxSteer lerp(.62,.17,|v|/26); desired wheel angle / STEER_REF is the normalised steer, re-tapered by speed in applyDrive (§1)
const RACK_RATE=2.2; // rad/s road-wheel rack rate × skill; divided by STEER_REF for normalised-input units (§4)
const RESPONSE_T=.35; // s. Baseline reaction-time budget; per-car tResp = RESPONSE_T/skill (§1,§3)
const INTERCEPT_MAX_T=2.5; // s. Horizon clamp for intercept lead time (~50 m at 20 m/s in the 100×70 m arena) (§2)
const REV_WATCH_SPEED=-1.5; // m/s. Longitudinal speed below this counts as reversing for the watchdog accumulator
const REV_WATCH_TIME=3.0; // s. Leaky-accumulator threshold: sustained reversing past this means escape/reverse is in a limit cycle
const REV_WATCH_BURST_T=.8; // s. Forced forward burst length when the watchdog fires (counts once reverse speed is killed; capped below)
const REV_WATCH_BURST_MAX=2.5; // s. Hard cap on total burst duration, including the deceleration phase
const _revWatch=new WeakMap<Car,{revT:number;burstT:number;burstAge:number}>(); // per-car watchdog state (no Car fields needed; GC'd with the car)
const PILELOCK_DIST=5.5; // m. Centre distance inside which a nose-to-nose pair can be contact-locked (bumper-touch centres are ~4–5.2 m for 4.15–5.15 m hulls)
const PILELOCK_TIME=2.5; // s. Leaky-accumulator threshold for a sustained lock (same +dt/−2dt pattern as the reverse watchdog)
const PILELOCK_BREAK_T=1.6; // s. Yielder reverse-burst length (within the existing escape-duration range .8–2.2 s; .7 s measured insufficient in the tandem form: +1.1 m gap, then re-lock)
const PILELOCK_COOLDOWN=4; // s. Per-car lock-break cooldown from trigger
const PILELOCK_SEP_RATE=1.2; // m/s. |separation rate| below this = centre distance is frozen despite drive intent into the partner
const _pileLock=new WeakMap<Car,{lockT:number;breakT:number;coolT:number;side:number}>(); // per-car pile-lock state (GC'd with the car)
function pickAITarget(car: Car): Car | null {
  const alive=S.cars.filter(c=>c!==car&&c.alive);
  if(!alive.length) return null;
  // hunter only locks the player nearby, else falls through to nearest below
  if(car.personality==='hunter'&&S.playerCar&&S.playerCar.alive&&S.playerCar.group.position.distanceToSquared(car.group.position)<=1600) return S.playerCar;
  if(car.personality==='bully'){
    const wounded=alive.filter(c=>c.damage>55);
    if(wounded.length) return wounded.sort((a,b)=>b.damage-a.damage)[0];
  }
  if(car.personality==='survivor'&&car.damage>60){
    return alive.sort((a,b)=>a.points-b.points)[0];
  }
  let best: Car | null=null,second: Car | null=null,third: Car | null=null,bd=1e9,sd=1e9,thd=1e9;
  for(const c of alive){
    const d=c.group.position.distanceToSquared(car.group.position);
    if(d<bd){ third=second; thd=sd; second=best; sd=bd; best=c; bd=d; }
    else if(d<sd){ third=second; thd=sd; second=c; sd=d; }
    else if(d<thd){ third=c; thd=d; }
  }
  // anti-cluster: don't pile onto a car another living AI is already chasing
  if(best&&second&&(car.personality==='aggressor'||car.personality==='survivor')){
    for(const o of S.cars) if(o!==car&&o.alive&&!o.isPlayer&&o.aiTarget===best) return second;
  }
  if(car.damage>65&&car.personality!=='survivor'){
    let pick=best!;
    if(second&&second.damage>pick.damage) pick=second;
    if(third&&third.damage>pick.damage) pick=third;
    return pick;
  }
  return best;
}
export function updateAI(car: Car,dt: number): void {
  if(S.mode!=='racing'){ applyDrive(car,0,0,true,false,false); return; }
  if(!car.alive){ applyDrive(car,0,0,true,false,false); return; }
  car.aiTimer-=dt;
  if(car.aiTimer<=0||!car.aiTarget||!car.aiTarget.alive){ car.aiTarget=pickAITarget(car); car.aiTimer=car.personality==='aggressor'?rand(.35,.9):rand(.7,1.8); }
  const t=car.aiTarget;
  const up=_upVec(car);
  // Flipped = disabled (see applyFlipDeath). `up` is still used below for steering.
  applyFlipDeath(car,dt,up);
  const pos=car.group.position;
  if(!t){
    _desired.set(0,0,0);
  } else {
    const tp=t.group.position;
    _desired.copy(tp);
    // aim at the target corner nearest us: corner hits spin the victim
    frontVector(t,_tf); _tf.y=0;
    if(_tf.lengthSq()>.0001){
      _tf.normalize();
      _tr.crossVectors(_tf,UP); // right = fwd x UP (+X when facing -Z); attacker left below is UP x fwd
      const hw=(t.build?.dims?.wid??2)/2*.8, hl=(t.build?.dims?.len??5)/2*.8;
      let bd=Infinity;
      for(let i=0;i<4;i++){
        const sx=i&1?1:-1, sz=i&2?1:-1;
        _corner.set(tp.x+_tr.x*sx*hw+_tf.x*sz*hl, tp.y, tp.z+_tr.z*sx*hw+_tf.z*sz*hl);
        const d=_corner.distanceToSquared(pos);
        if(d<bd){ bd=d; _desired.copy(_corner); }
      }
    }
    // time-to-intercept lead (§2): smallest t>0 with |r+vt·t|=ownSpeed·t (quadratic in t); aim corner + vt·t, t clamped to horizon
    const leadRx=_desired.x-pos.x, leadRz=_desired.z-pos.z;
    const leadTvx=t.body.velocity.x, leadTvz=t.body.velocity.z;
    const leadSp=Math.max(Math.hypot(car.body.velocity.x,car.body.velocity.z),car.stats.topSpeedMS*.5); // own speed for the intercept leg: current speed, floored at topSpeedMS/2 so t stays finite at launch
    const leadA=leadTvx*leadTvx+leadTvz*leadTvz-leadSp*leadSp;
    const leadB=2*(leadRx*leadTvx+leadRz*leadTvz), leadC=leadRx*leadRx+leadRz*leadRz;
    let leadT=-1;
    const leadDisc=leadB*leadB-4*leadA*leadC;
    if(Math.abs(leadA)>1e-6&&leadDisc>=0){
      const leadSq=Math.sqrt(leadDisc), leadT1=(-leadB-leadSq)/(2*leadA), leadT2=(-leadB+leadSq)/(2*leadA);
      if(leadT1>0) leadT=leadT1;
      if(leadT2>0&&(leadT<0||leadT2<leadT)) leadT=leadT2;
    } else if(Math.abs(leadB)>1e-6){ const leadTl=-leadC/leadB; if(leadTl>0) leadT=leadTl; }
    if(!(leadT>=0)){ // no positive root (faster fleeing target): 2 fixed-point iterations t←|r+vt·t|/ownSpeed, clamped each step
      const leadDen=Math.max(leadSp,1e-3);
      leadT=clamp(Math.sqrt(leadC)/leadDen,0,INTERCEPT_MAX_T);
      for(let leadI=0;leadI<2;leadI++) leadT=clamp(Math.hypot(leadRx+leadTvx*leadT,leadRz+leadTvz*leadT)/leadDen,0,INTERCEPT_MAX_T);
    } else leadT=clamp(leadT,0,INTERCEPT_MAX_T);
    _desired.x+=leadTvx*leadT; _desired.z+=leadTvz*leadT;
    if(car.personality==='survivor'&&car.damage>55){
      _desired.lerp(_centre,.6);
      let threat: Car | null=null,td=Infinity;
      for(const c of S.cars){ if(c!==car&&c.alive){ const d=c.group.position.distanceToSquared(pos); if(d<td){ td=d; threat=c; } } }
      if(threat){
        const dx=pos.x-threat.group.position.x, dz=pos.z-threat.group.position.z, dl=Math.hypot(dx,dz);
        if(dl>.01){ const push=6*clamp(1-dl/18,0,1); _desired.x+=dx/dl*push; _desired.z+=dz/dl*push; }
      }
    }
  }
  if(Math.abs(pos.x)>ARENA.hw-9||Math.abs(pos.z)>ARENA.hd-9){
    let outward=0;
    if(pos.x>ARENA.hw-9) outward=Math.max(outward,car.body.velocity.x);
    else if(pos.x<-(ARENA.hw-9)) outward=Math.max(outward,-car.body.velocity.x);
    if(pos.z>ARENA.hd-9) outward=Math.max(outward,car.body.velocity.z);
    else if(pos.z<-(ARENA.hd-9)) outward=Math.max(outward,-car.body.velocity.z);
    _desired.lerp(_centre,.65+clamp(outward*.03,0,.3));
  }
  const speed=Math.hypot(car.body.velocity.x,car.body.velocity.z);
  if(car.lowSpeedT==null) car.lowSpeedT=0;
  if(car.escapeT==null) car.escapeT=0;
  if(car.escapeCd==null) car.escapeCd=0;
  if(car.escapeLevel==null) car.escapeLevel=0;
  if(car.escapeSide==null) car.escapeSide=1;
  if(car.skill==null) car.skill=.82+(((car.id*37)%10)/9)*.23; // deterministic per-car skill 0.82-1.05, no per-frame random
  if(car._steerSm==null) car._steerSm=0; // smoothed steer tracker for rack rate limit (below); escape writes it directly
  // Wheelbase for pure pursuit; μg friction budget from stats and tire condition (no allocation).
  const wheelbase=car.build?.dims?.wheelbase ?? (car.build?.dims?.len??5)*.62; // carMesh.ts: wheelbase=len*.62
  const carLen=car.build?.dims?.len??5;
  const tResp=RESPONSE_T/car.skill; // s reaction budget: lookahead Ld=v·tResp and separation horizon closing·tResp both derive from this
  const tireMin=Math.min(car.tires[0],car.tires[1],car.tires[2],car.tires[3]);
  const mu=(car.stats.friction/FRICTION_REF)*(tireMin<25?.62:1); // .62 = applyDrive's deflated-tire (<25) grip tier, vehicles.ts
  const aLatMax=mu*GRAVITY*FRICTION_UTIL; // m/s². One friction budget shared by cornering (a_lat=v²κ) and braking (d=v²/(2a))
  frontVector(car,_fv); _fv.y=0; _fv.normalize();
  _lv.crossVectors(UP, _fv); // left of the car (for fwd=-Z this is -X)
  // reverse watchdog: leaky accumulator on longitudinal speed (same definition as car.fwdSpeed in vehicles.ts)
  let watch=_revWatch.get(car);
  if(!watch){ watch={revT:0,burstT:0,burstAge:0}; _revWatch.set(car,watch); }
  const fwdSpeed=car.body.velocity.x*_fv.x+car.body.velocity.z*_fv.z;
  watch.revT=clamp(watch.revT+dt*(fwdSpeed<REV_WATCH_SPEED?1:-2),0,REV_WATCH_TIME);
  let fwdBurst=watch.burstT>0;
  if(!fwdBurst&&watch.revT>=REV_WATCH_TIME){
    // sustained reversing: reverse-steer is rotating the nose away from the target, so "target behind" never clears.
    // Break the cycle: reset the accumulator, force a forward burst (below), and retarget next frame.
    watch.revT=0; watch.burstT=REV_WATCH_BURST_T; watch.burstAge=0; fwdBurst=true;
    car.aiTimer=0; car.reverseT=0; car.escapeT=0; car.lowSpeedT=0;
  }
  // Neighbour scan (no allocation): nearest car, nearest non-target in the forward cone, side counts within 6.5 m,
  // continuous separation offsets, and worst braking ratio vs non-targets (§3)
  let nbDx=0,nbDz=0,nbD2=Infinity,coneD2=Infinity,leftCount=0,rightCount=0;
  let sepX=0,sepZ=0,brakeRatio=Infinity;
  for(const o of S.cars){
    if(o===car||!o.alive) continue;
    const dx=o.group.position.x-pos.x, dz=o.group.position.z-pos.z;
    const d2=dx*dx+dz*dz;
    if(d2<nbD2){ nbD2=d2; nbDx=dx; nbDz=dz; }
    if(d2<=42.25){
      const lat=dx*_lv.x+dz*_lv.z;
      if(lat>0) leftCount++; else if(lat<0) rightCount++;
      if(o!==t&&d2<coneD2){
        const dl=Math.sqrt(d2);
        if(dl>.01&&(dx*_fv.x+dz*_fv.z)/dl>.75) coneD2=d2;
      }
    }
    if(o!==t){ // target excluded: contact with it is the objective; separation/braking govern traffic only
      const dl=Math.sqrt(d2);
      if(dl>1e-4){
        const sepR=(carLen+(o.build?.dims?.len??carLen))/2; // sum of half-lengths: centre distance at bumper touch
        const dirx=dx/dl, dirz=dz/dl;
        const closing=(car.body.velocity.x-o.body.velocity.x)*dirx+(car.body.velocity.z-o.body.velocity.z)*dirz; // >0 closing along centre line
        if(dl<sepR){
          const dEff=Math.max(dl-Math.max(closing,0)*tResp,0); // gap remaining after travelling during reaction budget
          const sepW=1-clamp(dEff/sepR,0,1);
          const sepPush=sepW*sepW*sepR; // m: (1−d/r)² cubic-potential gradient weight × bumper-touch distance (max offset sepR at contact)
          sepX-=dirx*sepPush; sepZ-=dirz*sepPush;
        }
        // derived braking: killing `closing` within bumper gap needs closing²≤2·aLatMax·gap (stopping distance inverted)
        if(closing>0&&(dx*_fv.x+dz*_fv.z)/dl>.75){
          const gap=Math.max(dl-sepR,0);
          const cAllow=Math.sqrt(2*aLatMax*gap);
          if(closing>cAllow){ const ratio=cAllow/closing; if(ratio<brakeRatio) brakeRatio=ratio; }
        }
      }
    }
  }
  _desired.x+=sepX; _desired.z+=sepZ;
  if(speed<2.5&&nbD2<16){
    const dl=Math.sqrt(nbD2);
    if(dl>.01){
      const push=5*clamp(1-dl/4,0,1);
      _desired.x-=nbDx/dl*push; _desired.z-=nbDz/dl*push;
    }
  }
  if(coneD2<=42.25){
    const dl=Math.sqrt(coneD2);
    if(dl>.01){
      const side=(_sideGap(pos,_lv.x,_lv.z)-2*leftCount>=_sideGap(pos,-_lv.x,-_lv.z)-2*rightCount)?1:-1;
      const push=.8*carLen*clamp(1-dl/6.5,0,1);
      _desired.x+=_lv.x*side*push; _desired.z+=_lv.z*side*push;
    }
  }
  _toT.copy(_desired).sub(pos); _toT.y=0;
  const dist=_toT.length(); _toT.normalize();
  const leftDot=_toT.dot(_lv), fwdDot=_toT.dot(_fv);
  const signed=Math.atan2(leftDot,fwdDot); // + = desired point to the left; doubles as pure-pursuit α (lookahead point lies along _toT dir)
  // pure pursuit (§1): Ld=v·tResp clamped to hull geometry, κ=2·sin(α)/Ld, δ=atan(κ·wheelbase), normalised by STEER_REF
  const lookDist=clamp(speed*tResp,.8*wheelbase,2.2*wheelbase);
  const kappa=2*Math.sin(signed)/lookDist;
  let steer=clamp(Math.atan(kappa*wheelbase)/STEER_REF,-1,1);
  if(Math.abs(signed)>2.6) steer=Math.sign(signed); // α≈π branch cut: sin(α)→0 would collapse δ even though the target is behind; saturate toward it
  let throttle=1, boosting=false;
  const ramp=clamp((60-S.raceTimer)/60,0,1);
  // escape state: expiry first, then stuck timer (paused in cooldown so it cannot re-arm), then trigger
  if(car.escapeCd>0) car.escapeCd-=dt;
  let escaping=false;
  if(fwdBurst){
    // A flat .8s expires mid-deceleration at audit speeds (2.5–6.2 m/s), ending the burst still reversing with the nose unmoved:
    // count the .8s only once reverse speed is killed, hard-capped so external pushes cannot extend it indefinitely.
    watch.burstAge+=dt;
    if(fwdSpeed>REV_WATCH_SPEED) watch.burstT=Math.max(0,watch.burstT-dt);
    if(watch.burstAge>=REV_WATCH_BURST_MAX) watch.burstT=0;
  } // burst decision below still applies this frame
  else if(car.escapeT>0){
    car.escapeT-=dt;
    if(car.escapeT<=0||speed>4){ car.escapeT=0; car.escapeCd=1.2; car.lowSpeedT=0; car.aiTimer=0; }
    else escaping=true;
  }
  if(!fwdBurst&&!escaping){
    if(speed<1.4){ if(car.escapeCd<=0) car.lowSpeedT+=dt; }
    else if(speed>2.5){
      car.lowSpeedT=0;
      if(car.escapeCd<=0&&speed>3) car.escapeLevel=0;
    }
    if(car.escapeCd<=0&&car.lowSpeedT>1.1){
      const jitter=((car.id*37)%10)/10; // deterministic per-car spread avoids synced reversing in a pile-up
      car.escapeT=.8+jitter*.5+Math.min(car.escapeLevel,3)*.3;
      car.escapeLevel++;
      car.lowSpeedT=0;
      car.reverseT=0; // escape supersedes behind-target reverse
      // swing nose away from nearest neighbour within 7m, else toward desired side
      if(nbD2<49&&nbD2>.0001) car.escapeSide=(nbDx*_lv.x+nbDz*_lv.z>0)?-1:1;
      else car.escapeSide=leftDot>=0?1:-1;
      if(_sideGap(pos,_lv.x*car.escapeSide,_lv.z*car.escapeSide)<4) car.escapeSide*=-1; // don't swing nose into a close wall
      escaping=true;
    }
  }
  if(!fwdBurst&&!escaping&&speed<1.3&&Math.abs(signed)>1.2) car.reverseT=Math.max(car.reverseT,.7);
  if(fwdBurst){
    throttle=1; // forced forward burst supersedes escape/reverse: pursuit steer above drives the nose around toward the target
  } else if(escaping){
    throttle=-.9;
    steer=-car.escapeSide*.9; // reversing inverts nose response, so opposite wheel sign swings nose to escapeSide
  } else if(car.reverseT>0){
    car.reverseT-=dt;
    throttle=-.85; steer=clamp(-signed*1.4,-1,1);
    if(speed>4) car.reverseT=0;
  } else {
    if(Math.abs(signed)>2.6) throttle=-.6;
    else if(Math.abs(signed)>1.6) throttle=.5;
    else if(Math.abs(signed)>0.9) throttle*=.75; // ease off at full lock instead of spinning into walls/piles (backstop; caps below take most-limiting value, not stacked)
    let vAllow=Infinity;
    if(throttle>0){
      vAllow=Math.sqrt(aLatMax/Math.max(Math.abs(kappa),1e-4)); // a_lat = v²κ ≤ aLatMax ⇒ vAllow = √(aLatMax/|κ|); 1e-4 guard keeps κ≈0 (straight) from dividing by zero
      let capF=clamp(vAllow/speed,.25,1); // floor .25: cap pace, never stall the car
      if(brakeRatio<1) capF=Math.min(capF,clamp(brakeRatio,.25,1)); // stopping-distance cap vs non-target ahead (§3)
      if(capF<throttle) throttle=capF; // most-limiting-wins vs tier above: same physical cause, multiplying would stall cars in the low-speed reverse zone
    }
    if(dist>7&&dist<20&&Math.abs(signed)<.35+.15*ramp&&speed<=vAllow&&car.boost>27-16*ramp&&car.personality!=='survivor'){ boosting=true; car.boost=clamp(car.boost-dt*26,0,100); } // no boost past the cornering limit; threshold lowered from 35-20*ramp after a 45 sim-s pace baseline (0 KOs, 223 damage)
  }
  if(!fwdBurst&&car.personality==='survivor'&&car.damage>55&&throttle>0) throttle*=.8;
  if(!fwdBurst&&throttle>0) throttle=clamp(throttle*(1+.15*ramp)*car.skill,0,1);
  if(!escaping) steer=clamp(steer*(0.75+0.3*car.skill),-1,1);
  // Pile-lock breaker: two cars nose-to-nose can stay contact-locked with frozen centre distance — either stalled
  // at ~0 m/s, or travelling as a tandem (one pushing forward, the other shoved backwards at matched speed, pair
  // rotating together at 2–5 m/s — measured staged; a speed-only detector misses the tandem form). The reverse
  // watchdog cannot break it: its forward burst drives the pushed car back into the partner. Detection therefore
  // keys on frozen separation (not own speed): intended throttle into a car ahead that is itself facing back at
  // us (mutual-ahead wedge; raw heading opposition decays to ≈−0.06 dot as the tandem pair rotates into its
  // stable wedge — measured, so opposition alone misses late-stage locks), with |separation rate| <
  // PILELOCK_SEP_RATE so ordinary head-on approaches (fast closing) never accumulate. Exactly one car yields:
  // in a tandem the pusher backs out (reversing the shoved car only accelerates the pair along its axis, the
  // pusher following at matched speed — measured), in a stall the higher-id car yields. The yielder reverses
  // with its nose swung aside (escapeSide convention) while the partner drives through the gap; revT/burst are
  // cleared at trigger and held at zero during the burst so the watchdog cannot fire it straight back in, and
  // aiTimer=0 at burst end retargets it. Detection runs on the computed throttle above, before applyDrive.
  let lockBreaking=false;
  {
    let lock=_pileLock.get(car);
    if(!lock){ lock={lockT:0,breakT:0,coolT:0,side:1}; _pileLock.set(car,lock); }
    if(lock.coolT>0) lock.coolT-=dt;
    if(lock.breakT>0){
      lock.breakT-=dt;
      if(lock.breakT>0){
        lockBreaking=true; throttle=-.9; steer=-lock.side*.9; boosting=false;
        watch.revT=0; watch.burstT=0; watch.burstAge=0; // watchdog stays silent during (and just after) the burst
      } else car.aiTimer=0; // burst done: retarget next frame
    }
    let pileDx=0,pileDz=0,pileD2=PILELOCK_DIST*PILELOCK_DIST,pileOfx=0,pileOfz=0;
    let pilePartner: Car | null=null;
    if(!lockBreaking&&lock.coolT<=0&&throttle>.3){
      for(const o of S.cars){
        if(o===car||!o.alive) continue;
        const dx=o.group.position.x-pos.x, dz=o.group.position.z-pos.z;
        const d2=dx*dx+dz*dz;
        if(d2>=pileD2||d2<.0001) continue;
        const dl=Math.sqrt(d2);
        if(dx*_fv.x+dz*_fv.z<.45*dl) continue; // partner must be ahead, not alongside/behind
        frontVector(o,_tf); _tf.y=0;
        if(_tf.lengthSq()<.0001) continue;
        _tf.normalize();
        if(-dx*_tf.x-dz*_tf.z<.35*dl) continue; // partner's nose must point back at us (mutual-ahead wedge), not a rear-end chase/push where it faces away
        const sepRate=((o.body.velocity.x-car.body.velocity.x)*dx+(o.body.velocity.z-car.body.velocity.z)*dz)/dl;
        if(Math.abs(sepRate)>=PILELOCK_SEP_RATE) continue; // distance still closing/opening: not locked yet
        pilePartner=o; pileDx=dx; pileDz=dz; pileD2=d2; pileOfx=_tf.x; pileOfz=_tf.z;
      }
      if(pilePartner){
        // Exactly one yielder (see block comment): tandem pusher backs out; tandem shoved car never yields;
        // otherwise (stall) the higher id yields.
        const pFwd=pilePartner.body.velocity.x*pileOfx+pilePartner.body.velocity.z*pileOfz;
        const tandemPusher=fwdSpeed>1&&pFwd<-1, tandemShoved=fwdSpeed<-1&&pFwd>1;
        if(!tandemPusher&&(tandemShoved||car.id<pilePartner.id)) pilePartner=null;
      }
    }
    if(pilePartner) lock.lockT=clamp(lock.lockT+dt,0,PILELOCK_TIME);
    else lock.lockT=clamp(lock.lockT-2*dt,0,PILELOCK_TIME);
    if(!lockBreaking&&pilePartner&&lock.lockT>=PILELOCK_TIME){
      const lat=pileDx*_lv.x+pileDz*_lv.z;
      lock.side=lat>0?-1:1; // swing nose away from the partner's side (escape convention, §escape above)
      if(Math.abs(lat)<1) lock.side=_sideGap(pos,_lv.x,_lv.z)>=_sideGap(pos,-_lv.x,-_lv.z)?1:-1; // dead-ahead partner: swing toward the roomier wall gap
      if(_sideGap(pos,_lv.x*lock.side,_lv.z*lock.side)<4) lock.side*=-1; // don't swing the nose into a close wall
      lock.lockT=0; lock.breakT=PILELOCK_BREAK_T; lock.coolT=PILELOCK_COOLDOWN;
      watch.revT=0; watch.burstT=0; watch.burstAge=0;
      car.reverseT=0; car.escapeT=0; car.lowSpeedT=0;
      lockBreaking=true; throttle=-.9; steer=-lock.side*.9; boosting=false;
    }
  }
  // rack rate limit (§4): Δsteer ≤ RACK_RATE·skill·dt/STEER_REF input-units/frame (dt is sim-time, clamped in main.ts); escape bypasses and reseeds tracker
  if(escaping||lockBreaking){ car._steerSm=steer; }
  else{
    const maxSteerDelta=RACK_RATE*car.skill*dt/STEER_REF;
    car._steerSm+=clamp(steer-car._steerSm,-maxSteerDelta,maxSteerDelta);
    steer=car._steerSm;
  }
  applyDrive(car,throttle,steer,false,false,boosting);
}
// Flipped = disabled: up.y<.25 sustained >2.5 sim-s kills the car. No scripted
// uprighting (real physics only — flipping is a terminal outcome, and an RL
// agent never sees a hidden teleport). stuckT resets so each flip episode
// starts a fresh timer. Player R-key reset in main.ts is unaffected (explicit
// human action). Shared with the external-driver hook path in main.ts so
// agent-driven opponents die flipped just like built-in AI.
export function applyFlipDeath(car: Car, dt: number, up?: THREE.Vector3): void {
  const u = up ?? _upVec(car);
  if (u.y < .25) { car.stuckT += dt; if (car.stuckT > 2.5) killCar(car, null); }
  else car.stuckT = 0;
}
const _tmpUp=new THREE.Vector3();
function _upVec(car: Car): THREE.Vector3 { _tmpUp.set(0,1,0).applyQuaternion(car.group.quaternion); return _tmpUp; }
function _sideGap(pos: THREE.Vector3,dx: number,dz: number): number {
  let t=Infinity;
  if(dx>.0001) t=Math.min(t,(ARENA.hw-pos.x)/dx);
  else if(dx<-.0001) t=Math.min(t,(-ARENA.hw-pos.x)/dx);
  if(dz>.0001) t=Math.min(t,(ARENA.hd-pos.z)/dz);
  else if(dz<-.0001) t=Math.min(t,(-ARENA.hd-pos.z)/dz);
  return Math.max(t,0);
}
