import * as THREE from 'three';
import { $, rand, V3, ordinal } from '../core/utils.js';
import { PAINTS, ACCENTS, AI_NAMES, AI_PERSONALITIES } from '../core/parts.js';
import { save, persist } from '../core/save.js';
import { S } from '../core/state.js';
import { createWorld, yawForDir } from '../physics/world.js';
import { createPhysicsCar } from '../physics/vehicles.js';
import { arenaScene } from '../three/arenaScene.js';
import { disposeObject } from '../three/meshKit.js';
import { refreshShowcase } from '../three/garageScene.js';
import { updateStatsPanel } from '../ui/builder.js';
import { addFeed, updateHUD, drawMinimap } from '../ui/hud.js';
import { ensureAudio, setSound, startEngineSound, stopEngineSound, startCrowd, stopCrowd, startSkid, stopSkid, playCheer } from '../audio/audioEngine.js';
// Race lifecycle: setup, countdown, finish, and return to garage.
let raceDeps = {};
export function initRace(deps){ raceDeps = deps || {}; }
let countdownT = 0;
let goT = 0;
let goTimer = null;
function hideGo(){
  goT = 0;
  if(goTimer !== null){ clearTimeout(goTimer); goTimer = null; }
  const el = $('countTxt');
  if(el) el.classList.add('hidden');
}
function cleanupDerby(){
  hideGo();
  if(S.carRoot){
    disposeObject(S.carRoot);
    arenaScene.remove(S.carRoot); S.carRoot=null;
  }
  S.cars=[]; S.playerCar=null; S.world=null;
}
function makeAICfg(i){
  const pick=a=>a[Math.floor(Math.random()*a.length)];
  return {
    body:pick(['muscle','sedan','sedan','wagon','pickup','compact','muscle']),
    engine:pick(['six','v8','v8','big','diesel']),
    drive:pick(['rwd','rwd','rwd','awd','fwd']),
    front:pick(['steel','steel','push','plow','stock']),
    rear:pick(['steel','steel','heavy','stock']),
    cage:pick(['basic','basic','pro','none']),
    tires:pick(['knobby','knobby','slick','wide']),
    color:PAINTS[(i*2+3)%PAINTS.length],
    accent:ACCENTS[i%ACCENTS.length],
    number:String(10+i*7%89),
    name:AI_NAMES[i%AI_NAMES.length],
    rust:Math.round(rand(15,85)),
  };
}
export function startDerby(){
  ensureAudio(); setSound(save.sound);
  cleanupDerby();
  $('garageUI').classList.add('hidden');
  $('resultsModal').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('feed').innerHTML=''; $('standings').innerHTML='';
  createWorld();
  S.carRoot=new THREE.Group(); arenaScene.add(S.carRoot);
  S.cars=[]; S.hitCooldowns.clear(); S.raceTime=0; S.raceTimer=180;
  raceDeps.resetInput && raceDeps.resetInput();
  S.shake=0; S.lastGear='Neutral';
  const total=S.opponents+1;
  const R=S.opponents<=5?15:20;
  const pSpawn={x:0,z:R};
  S.playerCar=createPhysicsCar({...S.cfg,name:(S.cfg.name||'YOU').toUpperCase()},true,pSpawn,yawForDir(0,-1));
  S.cars.push(S.playerCar);
  const pers=[...AI_PERSONALITIES];
  for(let i=0;i<S.opponents;i++){
    const a=Math.PI/2+(i+1)*(Math.PI*2/total);
    const sp={x:Math.cos(a)*R,z:Math.sin(a)*R};
    const dir=V3(-sp.x,0,-sp.z).normalize();
    const persName=pers[i%pers.length];
    S.cars.push(createPhysicsCar(makeAICfg(i),false,sp,yawForDir(dir.x,dir.z),persName));
  }
  for(const c of S.cars){
    c.group.position.copy(c.body.position);
    c.group.quaternion.copy({x:c.body.quaternion.x,y:c.body.quaternion.y,z:c.body.quaternion.z,w:c.body.quaternion.w});
  }
  raceDeps.rig && raceDeps.rig.resetForRace();
  S.mode='countdown'; countdownT=3.7;
  $('countTxt').classList.remove('hidden'); $('countTxt').textContent='3';
  startEngineSound(); startCrowd(); startSkid();
  addFeed('Race starting. Disable the other cars.');
  updateHUD(); drawMinimap();
}
export function exitToGarage(){
  if(S.playerCar){ save.lastDamage=Math.round(S.playerCar.damage); persist(); }
  raceDeps.resetInput && raceDeps.resetInput();
  S.mode='garage';
  stopEngineSound(); stopCrowd(); stopSkid();
  cleanupDerby();
  $('hud').classList.add('hidden');
  $('resultsModal').classList.add('hidden');
  $('garageUI').classList.remove('hidden');
  raceDeps.rig && raceDeps.rig.garageView();
  refreshShowcase(); updateStatsPanel();
}
export function finishDerby(reason){
  if(S.mode==='finished'||!S.playerCar) return;
  S.mode='finished';
  // ranking: alive first (by points), then dead by deadAt + points*0.01 (later death ranks higher)
  const aliveRank=S.cars.filter(c=>c.alive).sort((a,b)=>b.points-a.points);
  const deadRank=S.cars.filter(c=>!c.alive).sort((a,b)=>(b.deadAt+ b.points*.01)-(a.deadAt+a.points*.01));
  const ranking=[...aliveRank,...deadRank];
  const place=ranking.indexOf(S.playerCar)+1;
  const winner=ranking[0];
  const bonus=place===1?750:(place<=3?250:75);
  const scrapEarned=Math.round(S.playerCar.points*.8+S.playerCar.kos*150+bonus);
  save.lastDamage=Math.round(S.playerCar.damage);
  save.scrap+=scrapEarned;
  save.best=Math.max(save.best||0,S.playerCar.points);
  persist();
  const win=place===1;
  $('resultTitle').textContent=win?'You win':ordinal(place).toUpperCase()+' PLACE';
  $('resultSub').textContent= win
    ?`Last car running. Points and scrap earned are shown below.`
    :(reason==='wrecked'
      ?`Your car is disabled. ${winner.name} won. Repair and race again.`
      :`Time expired. ${winner.name} won on points. You finished ${ordinal(place)} of ${S.cars.length}.`);
  $('resPlace').textContent=ordinal(place);
  $('resPoints').textContent=S.playerCar.points.toLocaleString();
  $('resKos').textContent=S.playerCar.kos;
  $('resScrap').textContent='+'+scrapEarned.toLocaleString();
  if(win) playCheer(true); else playCheer(false);
  setTimeout(()=>{ if(S.mode==='finished') $('resultsModal').classList.remove('hidden'); },1100);
}
export function updateCountdown(dt){
  // GO! lifetime also enforced here if ticked after the switch to racing.
  if(S.mode==='racing'){
    if(goT>0){ goT-=dt; if(goT<=0) hideGo(); }
    return;
  }
  countdownT-=dt;
  const el=$('countTxt');
  if(countdownT<=0){
    S.mode='racing';
    el.textContent='Go';
    el.classList.remove('hidden');
    goT=0.7;
    if(goTimer!==null) clearTimeout(goTimer);
    // main.js stops ticking countdown once racing, so the timer guarantees the hide.
    goTimer=setTimeout(hideGo,700);
    addFeed('Green light — last car running wins.','good');
    playCheer(false);
    return;
  }
  const txt=countdownT>2.7?'3':countdownT>1.7?'2':'1';
  if(el.textContent!==txt) el.textContent=txt;
}

export function checkEndConditions(){
  if(S.mode!=='racing' || !S.playerCar) return;
  const aliveN = S.cars.filter(c=>c.alive).length;
  if(!S.playerCar.alive){ if(S.raceTime - S.playerCar.deadAt > 2.3) finishDerby('wrecked'); }
  else if(aliveN<=1) finishDerby('last');
  else if(S.raceTimer<=0) finishDerby('time');
}
