import * as THREE from 'three';
import { $, rand, V3, ordinal } from '../core/utils';
import { PAINTS, ACCENTS, AI_NAMES, AI_PERSONALITIES, rollPileSpots, rollTireSpots } from '../core/parts';
import { save, persist } from '../core/save';
import { S } from '../core/state';
import { createWorld, yawForDir } from '../physics/world';
import { createPhysicsCar } from '../physics/vehicles';
import { getStylePoints } from '../physics/damage';
import { arenaScene, layoutPiles, layoutTireStacks } from '../three/arenaScene';
import { disposeObject } from '../three/meshKit';
import { refreshShowcase } from '../three/garageScene';
import { updateStatsPanel } from '../ui/builder';
import { addFeed, updateHUD, drawMinimap } from '../ui/hud';
import { ensureAudio, setSound, startEngineSound, stopEngineSound, startCrowd, stopCrowd, startSkid, stopSkid, playCheer } from '../audio/audioEngine';
import type { CarConfig } from '../core/types';
import type { CameraRig } from './cameraRig';
interface RaceDeps {
  rig?: CameraRig;
  resetInput?: () => void;
}
let raceDeps: RaceDeps = {};
export function initRace(deps?: RaceDeps): void { raceDeps = deps || {}; }
let countdownT = 0;
let goT = 0;
let goTimer: ReturnType<typeof setTimeout> | null = null;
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
function makeAICfg(i: number): CarConfig {
  const pick=<T>(a: readonly T[]): T=>a[Math.floor(Math.random()*a.length)];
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
export function startDerby(): void {
  ensureAudio(); setSound(save.sound);
  cleanupDerby();
  $('garageUI')!.classList.add('hidden');
  $('resultsModal')!.classList.add('hidden');
  $('hud')!.classList.remove('hidden');
  $('feed')!.innerHTML=''; $('standings')!.innerHTML='';
  // Spawn grid first: pile positions are re-rolled per derby clear of every
  // spawn (never under a car at the start), then visuals + physics place the
  // piles from the same PILE_SPOTS.
  const total=S.opponents+1;
  const R=S.opponents<=5?15:20;
  const spawns=[{x:0,z:R}];
  for(let i=0;i<S.opponents;i++){
    const a=Math.PI/2+(i+1)*(Math.PI*2/total);
    spawns.push({x:Math.cos(a)*R,z:Math.sin(a)*R});
  }
  rollPileSpots(spawns);
  rollTireSpots(spawns);
  layoutPiles();
  layoutTireStacks();
  createWorld();
  S.carRoot=new THREE.Group(); arenaScene.add(S.carRoot);
  S.cars=[]; S.hitCooldowns.clear(); S.raceTime=0; S.raceTimer=180;
  raceDeps.resetInput && raceDeps.resetInput();
  S.shake=0; S.lastGear='Neutral';
  S.playerCar=createPhysicsCar({...S.cfg,name:(S.cfg.name||'YOU').toUpperCase()},true,spawns[0]!,yawForDir(0,-1));
  if(save.lastDamage>0) S.playerCar.engineCond=100-Math.min(15,save.lastDamage*.15);
  S.cars.push(S.playerCar);
  const pers=[...AI_PERSONALITIES];
  for(let i=0;i<S.opponents;i++){
    const sp=spawns[i+1]!;
    const dir=V3(-sp.x,0,-sp.z).normalize();
    const persName=pers[i%pers.length];
    S.cars.push(createPhysicsCar(makeAICfg(i),false,sp,yawForDir(dir.x,dir.z),persName));
  }
  for(const c of S.cars){
    c.group.position.set(c.body.position.x,c.body.position.y,c.body.position.z);
    c.group.quaternion.set(c.body.quaternion.x,c.body.quaternion.y,c.body.quaternion.z,c.body.quaternion.w);
  }
  raceDeps.rig && raceDeps.rig.resetForRace();
  S.mode='countdown'; countdownT=3.7;
  $('countTxt')!.classList.remove('hidden'); $('countTxt')!.textContent='3';
  startEngineSound(); startCrowd(); startSkid();
  addFeed('Race starting. Disable the other cars.');
  updateHUD(); drawMinimap();
}
export function exitToGarage(): void {
  if(S.playerCar){ save.lastDamage=Math.round(S.playerCar.damage); persist(); }
  raceDeps.resetInput && raceDeps.resetInput();
  S.mode='garage';
  stopEngineSound(); stopCrowd(); stopSkid();
  cleanupDerby();
  $('hud')!.classList.add('hidden');
  $('resultsModal')!.classList.add('hidden');
  $('garageUI')!.classList.remove('hidden');
  raceDeps.rig && raceDeps.rig.garageView();
  refreshShowcase(); updateStatsPanel();
}
export function finishDerby(reason: string): void {
  if(S.mode==='finished'||!S.playerCar) return;
  S.mode='finished';
  // ranking: alive first (by points), then dead by deadAt + points*0.01 (later death ranks higher)
  const aliveRank=S.cars.filter(c=>c.alive).sort((a,b)=>b.points-a.points);
  const deadRank=S.cars.filter(c=>!c.alive).sort((a,b)=>(b.deadAt+ b.points*.01)-(a.deadAt+a.points*.01));
  const ranking=[...aliveRank,...deadRank];
  const place=ranking.indexOf(S.playerCar)+1;
  const winner=ranking[0];
  const bonus=place===1?500:(place<=3?200:50);
  const scrapEarned=Math.round(Math.max(0,S.playerCar.points-getStylePoints(S.playerCar))*.4)+S.playerCar.kos*200+bonus;
  save.lastDamage=Math.round(S.playerCar.damage);
  save.scrap+=scrapEarned;
  save.best=Math.max(save.best||0,S.playerCar.points);
  persist();
  const win=place===1;
  $('resultTitle')!.textContent=win?'You win':ordinal(place).toUpperCase()+' PLACE';
  $('resultSub')!.textContent= win
    ?`Last car running. Points and scrap earned are shown below.`
    :(reason==='wrecked'
      ?`Your car is disabled. ${winner.name} won. Repair and race again.`
      :`Time expired. ${winner.name} won on points. You finished ${ordinal(place)} of ${S.cars.length}.`);
  $('resPlace')!.textContent=ordinal(place);
  $('resPoints')!.textContent=S.playerCar.points.toLocaleString();
  $('resKos')!.textContent=String(S.playerCar.kos);
  $('resScrap')!.textContent='+'+scrapEarned.toLocaleString();
  if(win) playCheer(true); else playCheer(false);
  setTimeout(()=>{ if(S.mode==='finished') $('resultsModal')!.classList.remove('hidden'); },1100);
}
export function updateCountdown(dt: number): void {
  // GO! lifetime also enforced here if ticked after the switch to racing.
  if(S.mode==='racing'){
    if(goT>0){ goT-=dt; if(goT<=0) hideGo(); }
    return;
  }
  countdownT-=dt;
  const el=$('countTxt')!;
  if(countdownT<=0){
    S.mode='racing';
    el.textContent='Go';
    el.classList.remove('hidden');
    goT=0.7;
    if(goTimer!==null) clearTimeout(goTimer);
    // main.ts stops ticking countdown once racing, so the timer guarantees the hide.
    goTimer=setTimeout(hideGo,700);
    addFeed('Green light — last car running wins.','good');
    playCheer(false);
    return;
  }
  const txt=countdownT>2.7?'3':countdownT>1.7?'2':'1';
  if(el.textContent!==txt) el.textContent=txt;
}

export function checkEndConditions(): void {
  if(S.mode!=='racing' || !S.playerCar) return;
  const aliveN = S.cars.filter(c=>c.alive).length;
  if(!S.playerCar.alive){ if(S.raceTime - S.playerCar.deadAt > 2.3) finishDerby('wrecked'); }
  else if(aliveN<=1) finishDerby('last');
  else if(S.raceTimer<=0) finishDerby('time');
}
