import * as THREE from 'three';
import { $, clamp } from '../core/utils';
import { ARENA } from '../core/parts';
import { S } from '../core/state';
import { getStylePoints } from '../physics/damage';
import type { Car } from '../core/types';
let dmgFlashVal = 0; let toastTimer: ReturnType<typeof setTimeout> | undefined; let standingsSig = '';
// HUD roots are static after parse, so cache after first lookup instead of getElementById per tick.
const elCache = new Map<string, HTMLElement>();
function el(id: string): HTMLElement | null { let n: HTMLElement | null | undefined = elCache.get(id); if(!n){ n=document.getElementById(id); if(n) elCache.set(id,n); } return n ?? null; }
let miniCtx: CanvasRenderingContext2D | null = null;
const _miniFwd = new THREE.Vector3();
export function toast(msg: string): void { const t=$('toast')!; t.textContent=msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.classList.remove('show'),2600); }

export function showPopup(main: string,sub?: string): void {
  if(!main&&!sub) return;
  const p=$('popup')!; $('popupMain')!.textContent=main; $('popupSub')!.textContent=sub||'';
  p.classList.remove('show'); void p.offsetWidth; p.classList.add('show');
}
export function flashDamage(v: number): void { dmgFlashVal=clamp(v,.25,1); }
export function addFeed(text: string,type: string=''): void {
  const feed=$('feed'); if(!feed) return;
  const d=document.createElement('div'); d.className='feedItem '+type; d.textContent=text; d.style.transition='opacity .5s';
  feed.prepend(d);
  while(feed.children.length>5) feed.lastChild!.remove();
  setTimeout(()=>{ d.style.opacity='0'; setTimeout(()=>d.remove(),520); },4200);
}
export function updateStandings(): void {
  if(!S.cars.length) return;
  const sorted=[...S.cars].sort((a,b)=> b.points-a.points);
  // Skip the DOM rewrite when the ranked list is unchanged (HUD ticks ~11x/s);
  // the child check covers the list being cleared externally between races.
  const sig=sorted.map(c=>(c===S.playerCar?'*':'')+c.name+'|'+c.points+'|'+(c.alive?1:0)).join(';');
  const standingsEl=el('standings')!;
  if(sig===standingsSig&&standingsEl.childElementCount) return;
  standingsSig=sig;
  const rows=sorted.slice(0,5).map((c,i)=>({c,rank:i+1}));
  const playerRank=sorted.indexOf(S.playerCar!);
  if(S.playerCar&&!rows.some(r=>r.c===S.playerCar)) rows.push({c:S.playerCar,rank:playerRank>=0?playerRank+1:rows.length+1});
  standingsEl.innerHTML=rows.map(({c,rank})=>`<li class="${c===S.playerCar?'me':''} ${c.alive?'':'dead'}"><span>${rank}. ${c.name}</span><span>${c.points}</span></li>`).join('');
}
let healthHi='';
function zoneColor(v: number): string { return v<30?'#d94f3d':v<60?'#e8641b':'#3d4247'; }
function setZone(id: string,v: number): void { const n=el(id); if(n) n.style.fill=zoneColor(v); }
function setHealthVal(id: string,v: number): void { const n=el(id); if(!n) return; n.textContent=Math.round(v)+'%'; n.style.color=v<30?'#d94f3d':v<60?'#e8641b':''; }
function updateCarHealth(p: Car,bodyPct: number,engPct: number,minTire: number): void {
  setZone('healthNoseZone',engPct);
  setZone('healthBodyZone',bodyPct);
  const tires=p.tires||[];
  setZone('healthWheelFL',tires[0]); setZone('healthWheelFR',tires[1]);
  setZone('healthWheelRL',tires[2]); setZone('healthWheelRR',tires[3]);
  const worst=isFinite(minTire)?minTire:100;
  setHealthVal('healthBodyVal',bodyPct); setHealthVal('healthEngineVal',engPct); setHealthVal('healthTireVal',worst);
  const recent=p.lastHitZone&&p.lastHitAt!=null&&(S.raceTime-p.lastHitAt)<1.2;
  const hi=recent?p.lastHitZone:'';
  if(hi!==healthHi){
    healthHi=hi!;
    const nose=el('healthNoseZone'), body=el('healthBodyZone');
    if(nose){ const on=hi==='front'; nose.style.stroke=on?'#e8e6df':''; nose.style.strokeWidth=on?'2':''; }
    if(body){ const on=hi==='rear'||hi==='side'; body.style.stroke=on?'#e8e6df':''; body.style.strokeWidth=on?'2':''; }
  }
}
export function updateHUD(): void {
  if(!S.playerCar) return;
  const p=S.playerCar;
  let minTire=Infinity; for(const v of p.tires) if(v<minTire) minTire=v;
  const bodyPct=Math.round(100-p.damage), engPct=Math.round(p.engineCond), tirePct=Math.round(minTire);
  const barBody=el('barBody')!; barBody.style.width=bodyPct+'%'; barBody.style.background='#e8641b';
  el('valBody')!.textContent=String(bodyPct);
  const barEng=el('barEng')!; barEng.style.width=engPct+'%'; barEng.style.background='#e8641b';
  el('valEng')!.textContent=String(engPct);
  const barTire=el('barTire')!; barTire.style.width=tirePct+'%'; barTire.style.background='#e8641b';
  el('valTire')!.textContent=String(tirePct);
  updateCarHealth(p,bodyPct,engPct,minTire);
  const boostPct=Math.round(p.boost);
  const barBoost=el('barBoost')!; barBoost.style.width=boostPct+'%'; el('valBoost')!.textContent=String(boostPct);
  const t=Math.max(0,S.raceTimer), mm=Math.floor(t/60), ss=Math.floor(t%60);
  const timerTxt=el('timerTxt')!; timerTxt.textContent=mm+':'+String(ss).padStart(2,'0');
  timerTxt.classList.toggle('low',t<31&&S.mode==='racing');
  let alive=0; for(const c of S.cars) if(c.alive) alive++;
  el('aliveTxt')!.textContent=alive+' cars left';
  el('scoreTxt')!.textContent=p.points.toLocaleString();
  const kosEl=el('kosTxt'); if(kosEl) kosEl.textContent=String(p.kos);
  const hn=el('hudCarName'); if(hn) hn.textContent=(p.cfg.name||'YOU')+' #'+(p.cfg.number||'');
  el('scrapRunTxt')!.textContent='+'+Math.round(Math.max(0,p.points-getStylePoints(p))*.4+p.kos*200).toLocaleString()+' scrap so far'; // matches finishDerby payout (excl. placement bonus; style pts mint no scrap)
  el('speedTxt')!.textContent=String(Math.round(p.speedMph||0));
  el('gearTxt')!.textContent=p.alive?S.lastGear:'Wrecked';
  updateStandings();
}
export function drawMinimap(): void {
  const cv=el('minimap') as HTMLCanvasElement | null; if(!cv||!S.cars.length) return;
  const g=miniCtx||(miniCtx=cv.getContext('2d')!), W=cv.width, H=cv.height;
  g.clearRect(0,0,W,H);
  const mx=(x: number)=>(x+ARENA.hw)/(ARENA.hw*2)*W, mz=(z: number)=>(0.5+z/(ARENA.hd*2))*H; // north (-Z) up, east (+X) right
  g.strokeStyle='#e8641b'; g.lineWidth=2; g.strokeRect(mx(-ARENA.hw),mz(-ARENA.hd),mx(ARENA.hw)-mx(-ARENA.hw),mz(ARENA.hd)-mz(-ARENA.hd));
  g.fillStyle='rgba(232,230,223,.06)'; g.fillRect(mx(-ARENA.hw),mz(-ARENA.hd),mx(ARENA.hw)-mx(-ARENA.hw),mz(ARENA.hd)-mz(-ARENA.hd));
  for(const c of S.cars){
    const x=mx(c.group.position.x), y=mz(c.group.position.z);
    if(c===S.playerCar){
      g.fillStyle='#fff'; g.beginPath(); g.arc(x,y,4.4,0,7); g.fill();
      g.strokeStyle='#e8641b'; g.lineWidth=2; g.beginPath(); g.arc(x,y,7,0,7); g.stroke();
      const f=_miniFwd.set(0,0,-1).applyQuaternion(c.group.quaternion);
      g.strokeStyle='#fff'; g.lineWidth=2; g.beginPath(); g.moveTo(x,y); g.lineTo(x+f.x*12,y+f.z*12); g.stroke();
    } else if(c.alive){
      g.fillStyle=c.cfg.color||'#f66'; g.beginPath(); g.arc(x,y,3.6,0,7); g.fill();
      g.strokeStyle='rgba(0,0,0,.55)'; g.lineWidth=1; g.stroke();
    } else {
      g.strokeStyle='#9aa0a3'; g.lineWidth=2;
      g.beginPath(); g.moveTo(x-3,y-3); g.lineTo(x+3,y+3); g.moveTo(x+3,y-3); g.lineTo(x-3,y+3); g.stroke();
    }
  }
}

export function tickDamageFlash(dt: number): void {
  if(dmgFlashVal>0){ dmgFlashVal=Math.max(0,dmgFlashVal-dt*1.6); }
  el('dmgFlash')!.style.opacity = dmgFlashVal.toFixed(2);
}
