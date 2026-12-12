import * as THREE from 'three';
import { seededRand } from '../core/utils';
export function canvasTex(w: number,h: number,draw: (g: CanvasRenderingContext2D,w: number,h: number) => void,rx = 1,ry = 1){
  const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
  draw(cv.getContext('2d')!,w,h);
  const t=new THREE.CanvasTexture(cv);
  t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(rx,ry);
  t.anisotropy=4; t.colorSpace=THREE.SRGBColorSpace;
  return t;
}
export const concreteTex = canvasTex(512,512,(g,w,h)=>{
  g.fillStyle='#3d4148'; g.fillRect(0,0,w,h);
  const r=seededRand(7);
  for(let i=0;i<2600;i++){ g.fillStyle=`rgba(${20+r()*60},${22+r()*60},${26+r()*60},${.25+r()*.4})`; g.fillRect(r()*w,r()*h,2+r()*5,2+r()*5); }
  for(let i=0;i<14;i++){ g.fillStyle=`rgba(12,12,14,${.08+r()*.15})`; g.beginPath(); g.ellipse(r()*w,r()*h,20+r()*70,12+r()*40,r()*3,0,7); g.fill(); }
  g.strokeStyle='rgba(18,18,22,.85)'; g.lineWidth=5;
  g.strokeRect(0,0,w,h); g.beginPath(); g.moveTo(w/2,0); g.lineTo(w/2,h); g.moveTo(0,h/2); g.lineTo(w,h/2); g.stroke();
},7,5);
export const mudTex = canvasTex(512,512,(g,w,h)=>{
  g.fillStyle='#4a3520'; g.fillRect(0,0,w,h);
  const r=seededRand(31);
  for(let i=0;i<3400;i++){ const s=r(); g.fillStyle=`rgba(${58+s*70},${40+s*46},${22+s*26},${.3+r()*.5})`; g.beginPath(); g.ellipse(r()*w,r()*h,3+r()*16,2+r()*9,r()*3,0,7); g.fill(); }
  g.strokeStyle='rgba(30,20,10,.26)'; g.lineWidth=9; // softened + fewer: big coherent arcs were the strongest tiling tell from chase cam
  for(let i=0;i<6;i++){ g.beginPath(); g.arc(r()*w,r()*h,40+r()*150,r()*3,r()*3+1.6); g.stroke(); }
},10,7);
mudTex.anisotropy=16; // far mud at grazing angles shimmers without it at speed (three clamps to device max)
export const corrugatedTex = canvasTex(256,256,(g,w,h)=>{
  g.fillStyle='#39424f'; g.fillRect(0,0,w,h);
  for(let x=0;x<w;x+=32){ const gr=g.createLinearGradient(x,0,x+32,0); gr.addColorStop(0,'#2b333f'); gr.addColorStop(.45,'#59657a'); gr.addColorStop(.55,'#4a5568'); gr.addColorStop(1,'#272f3a'); g.fillStyle=gr; g.fillRect(x,0,32,h); }
  const r=seededRand(12); for(let i=0;i<260;i++){ g.fillStyle=`rgba(90,55,25,${r()*.3})`; g.fillRect(r()*w,r()*h,2,2+r()*9); }
},8,2);
export const rollupTex = canvasTex(512,512,(g,w,h)=>{
  g.fillStyle='#5b6675'; g.fillRect(0,0,w,h);
  for(let y=0;y<h;y+=42){ const gr=g.createLinearGradient(0,y,0,y+42); gr.addColorStop(0,'#788394'); gr.addColorStop(.8,'#525d6e'); gr.addColorStop(1,'#232a35'); g.fillStyle=gr; g.fillRect(0,y,w,42); g.fillStyle='rgba(0,0,0,.5)'; g.fillRect(0,y+40,w,2); }
  g.fillStyle='rgba(20,24,32,.75)'; g.font='900 44px Oswald, sans-serif'; g.textAlign='center';
  g.fillText('STEEL MONEY',w/2,120); g.font='700 24px Oswald, sans-serif'; g.fillText('EST. 1974 — HIT HARD',w/2,156);
  const r=seededRand(9); for(let i=0;i<180;i++){ g.fillStyle=`rgba(105,60,28,${r()*.4})`; g.fillRect(r()*w,r()*h,2+r()*4,2+r()*8); }
});
export const neonTex = canvasTex(1024,256,(g,w,h)=>{
  g.clearRect(0,0,w,h);
  g.strokeStyle='#22d3ee'; g.lineWidth=6; g.shadowColor='#22d3ee'; g.shadowBlur=22;
  g.strokeRect(18,18,w-36,h-36); g.strokeRect(18,18,w-36,h-36);
  g.textAlign='center'; g.shadowColor='#ff2d95'; g.shadowBlur=30; g.fillStyle='#ffd7f2';
  g.font='900 92px "Archivo Black", Impact, sans-serif'; g.fillText('STEEL MONEY',w/2,118);
  g.shadowColor='#ffb02e'; g.fillStyle='#ffe9c4'; g.font='700 46px Oswald, sans-serif';
  g.fillText('— G A R A G E —',w/2,192);
});
export function posterTex(line1: string,line2: string,bg: string,fg: string){
  return canvasTex(256,340,(g,w,h)=>{
    g.fillStyle=bg; g.fillRect(0,0,w,h);
    g.strokeStyle=fg; g.lineWidth=8; g.strokeRect(14,14,w-28,h-28);
    g.fillStyle=fg; g.textAlign='center';
    g.font='900 40px "Archivo Black", Impact, sans-serif';
    line1.split(' ').forEach((word,i)=>g.fillText(word,w/2,105+i*48));
    g.font='700 22px Oswald, sans-serif'; g.fillText(line2,w/2,h-58);
  });
}
export const bannerTex = canvasTex(1024,200,(g,w,h)=>{
  g.fillStyle='#17507e'; g.fillRect(0,0,w,h);
  g.fillStyle='#0d3a5f'; g.fillRect(0,h-26,w,26);
  g.strokeStyle='#ffd76a'; g.lineWidth=5; g.beginPath(); g.ellipse(w/2,h/2,w*.47,h*.44,0,0,7); g.stroke();
  g.textAlign='center'; g.font='900 74px "Archivo Black", Impact, sans-serif';
  g.shadowColor='#000'; g.shadowBlur=6; g.fillStyle='#ffffff'; g.fillText('STEEL MONEY GAMES!',w/2,104);
  g.shadowBlur=0; g.font='700 26px Oswald, sans-serif'; g.fillStyle='#ffd76a'; g.fillText('★ DEMOLITION DERBY ★',w/2,152);
});
export const crowdTex = canvasTex(512,128,(g,w,h)=>{
  g.fillStyle='#141a26'; g.fillRect(0,0,w,h);
  const r=seededRand(55); const cols=['#e8b08a','#c68642','#8a5a34','#f2c9a4','#d9534f','#4f83cc','#58e08a','#ffd76a'];
  for(let y=0;y<4;y++) for(let x=0;x<64;x++){
    g.fillStyle=cols[Math.floor(r()*cols.length)];
    g.beginPath(); g.arc(6+x*8+ (r()*3-1.5), 18+y*30, 3.4, 0, 7); g.fill();
    g.fillRect(3+x*8, 20+y*30, 6, 9);
  }
},6,1);
export const chainlinkTex = canvasTex(128,128,(g,w,h)=>{
  g.clearRect(0,0,w,h); g.strokeStyle='rgba(185,200,220,1)'; g.lineWidth=2.4;
  for(let i=-h;i<w+h;i+=10){ g.beginPath(); g.moveTo(i,0); g.lineTo(i+h,h); g.stroke(); g.beginPath(); g.moveTo(i+h,0); g.lineTo(i,h); g.stroke(); }
},24,3); // 8m fence plane: repeatY 3 keeps diamonds near-square on the 80m fences (repeatY 1 stretched them ~2.4:1 vertically, screenshot-verified)
export const softCircleTex = canvasTex(64,64,(g,w,h)=>{
  const gr=g.createRadialGradient(32,32,2,32,32,30);
  gr.addColorStop(0,'rgba(255,255,255,1)'); gr.addColorStop(.5,'rgba(255,255,255,.45)'); gr.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle=gr; g.fillRect(0,0,w,h);
});
export function numberTex(num: string,bg: string,fg: string){
  return canvasTex(256,256,(g,w,h)=>{
    g.clearRect(0,0,w,h);
    g.fillStyle=bg; g.beginPath(); g.roundRect(10,52,w-20,150,18); g.fill();
    g.strokeStyle='#111'; g.lineWidth=7; g.stroke();
    g.fillStyle=fg; g.textAlign='center'; g.font='900 118px "Archivo Black", Impact, sans-serif';
    g.fillText(num||'00',w/2,176);
  });
}

