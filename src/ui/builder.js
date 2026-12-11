import { $ } from '../core/utils.js';
import { BODIES, ENGINES, DRIVES, BUMPERS_F, BUMPERS_R, CAGES, TIRES, PAINTS, ACCENTS } from '../core/parts.js';
import { save, persist } from '../core/save.js';
import { S } from '../core/state.js';
import { computeStats, weightClass } from '../core/stats.js';
import { refreshShowcase } from '../three/garageScene.js';
import { ensureAudio, playClick } from '../audio/audioEngine.js';
import { toast } from './hud.js';
// Garage builder UI: part selection, stat panel, and garage controls.
let builderHooks = {};
function isOwned(cat,id,def){ return def.cost===0 || save.owned[cat+':'+id]; }
const PART_DEFS={body:BODIES,engine:ENGINES,drive:DRIVES,front:BUMPERS_F,rear:BUMPERS_R,cage:CAGES,tires:TIRES};
// Deltas shown vs fitted part; massKg (neutral) is always prepended.
const CATEGORY_STATS={body:['massKg','armor'],engine:['hp','accel'],drive:['handling'],front:['armor'],rear:['armor'],cage:['armor'],tires:['handling','tireDur']};
const DETAIL_FOR={bodyOpts:'body',engineOpts:'engine',driveOpts:'drive',frontOpts:'front',rearOpts:'rear',cageOpts:'cage',tireOpts:'tires'};
const PART_SPEC={
  body:d=>`${d.mass.toLocaleString()} kg · nose ${d.nose}`,
  engine:d=>`${d.hp} hp · ${d.torque.toLowerCase()} torque`,
  drive:d=>`${d.driven.length}WD · ${d.grip} grip`,
  front:d=>`${d.armor} armour · ×${d.dmg} impact`,
  rear:d=>`${d.armor} armour · ×${d.dmg} impact`,
  cage:d=>d.armor?`${d.armor} armour · −${Math.round((1-d.prot)*100)}% damage taken`:'No cage armour',
  tires:d=>`${d.friction} friction · ×${d.dur} tire life`,
};
function partDetailText(cat,id){
  const def=PART_DEFS[cat]?.[id]; if(!def) return '';
  const spec=PART_SPEC[cat]?.(def);
  return spec?`${spec} — ${def.desc}`:def.desc;
}
function setDetail(cid,cat,id,preview=false){
  const el=document.querySelector(`.partDetail[data-for="${cid}"]`); if(!el) return;
  el.textContent=partDetailText(cat,id);
  el.classList.toggle('preview',preview);
}
export function refreshPartDetails(){
  document.querySelectorAll('.partDetail').forEach(el=>{
    const cat=DETAIL_FOR[el.dataset.for]; if(!cat) return;
    el.textContent=partDetailText(cat,S.cfg[cat]);
    el.classList.remove('preview');
  });
}
function deltaHTML(cat,id,base){
  const cand=computeStats({...S.cfg,[cat]:id});
  const keys=[...new Set(['massKg',...(CATEGORY_STATS[cat]||[])])];
  const parts=[];
  for(const key of keys){
    if(key==='tireDur'){
      const pct=base.tireDur?Math.round((cand.tireDur-base.tireDur)/base.tireDur*100):0;
      if(pct) parts.push(`<span class="${pct>0?'dUp':'dDown'}">${pct>0?'+':'−'}${Math.abs(pct)}% dur</span>`);
      continue;
    }
    const d=Math.round(cand[key]-base[key]); if(!d) continue;
    const unit=key==='massKg'?' kg':key==='hp'?' hp':'';
    const cls=key==='massKg'?'dMass':(d>0?'dUp':'dDown');
    parts.push(`<span class="${cls}">${d>0?'+':'−'}${Math.abs(d)}${unit}</span>`);
  }
  return parts.length?parts.join(''):'<span class="dStd">Standard fit</span>';
}
function refreshCardMeta(base){
  document.querySelectorAll('.optBtn').forEach(b=>{
    const cat=b.dataset.cat, id=b.dataset.id, def=PART_DEFS[cat]?.[id];
    const deltas=b.querySelector('.deltas'); if(deltas) deltas.innerHTML=deltaHTML(cat,id,base);
    const cost=b.querySelector('.cost');
    if(cost&&def){
      if(S.cfg[cat]===id||def.cost===0){ cost.textContent=''; cost.classList.remove('owned'); }
      else if(isOwned(cat,id,def)){ cost.textContent='Owned'; cost.classList.add('owned'); }
      else{ cost.textContent=`${def.cost} scrap`; cost.classList.remove('owned'); }
    }
  });
}
export function populateOptions(){
  const cats=[
    ['bodyOpts','body',BODIES],['engineOpts','engine',ENGINES],['driveOpts','drive',DRIVES],
    ['frontOpts','front',BUMPERS_F],['rearOpts','rear',BUMPERS_R],['cageOpts','cage',CAGES],['tireOpts','tires',TIRES],
  ];
  for(const [cid,key,defs] of cats){
    const wrap=$(cid); wrap.innerHTML='';
    for(const [id,def] of Object.entries(defs)){
      const btn=document.createElement('button');
      btn.className='optBtn'; btn.dataset.cat=key; btn.dataset.id=id;
      btn.title=def.label;
      btn.innerHTML=`<span class="nm">${def.label}</span><span class="meta"><span class="fitTag">Fitted</span><span class="cost"></span><span class="deltas"></span></span>`;
      btn.addEventListener('click',()=>selectPart(key,id,def));
      btn.addEventListener('mouseenter',()=>setDetail(cid,key,id,true));
      btn.addEventListener('focus',()=>setDetail(cid,key,id,true));
      btn.addEventListener('mouseleave',()=>setDetail(cid,key,S.cfg[key]));
      btn.addEventListener('blur',()=>setDetail(cid,key,S.cfg[key]));
      wrap.appendChild(btn);
    }
  }
  const mkSw=(cid,list,get,set)=>{
    const wrap=$(cid); wrap.innerHTML='';
    list.forEach(col=>{
      const b=document.createElement('button');
      b.className='sw'; b.style.background=col; b.dataset.col=col;
      b.addEventListener('click',()=>{ set(col); ensureAudio(); playClick(); });
      wrap.appendChild(b);
    });
  };
  mkSw('colorSwatches',PAINTS,()=>S.cfg.color,v=>{ S.cfg.color=v; $('colorInput').value=v; persist(); refreshShowcase(); refreshSelections(); });
  mkSw('accentSwatches',ACCENTS,()=>S.cfg.accent,v=>{ S.cfg.accent=v; persist(); refreshShowcase(); refreshSelections(); });
  refreshSelections(); // fill deltas/cost/detail for freshly built cards
}
export function refreshSelections(){
  document.querySelectorAll('.optBtn').forEach(b=>{
    b.classList.toggle('sel', S.cfg[b.dataset.cat]===b.dataset.id);
  });
  refreshCardMeta(computeStats(S.cfg));
  refreshPartDetails();
  document.querySelectorAll('#colorSwatches .sw').forEach(b=>b.classList.toggle('sel',b.dataset.col.toLowerCase()===S.cfg.color.toLowerCase()));
  document.querySelectorAll('#accentSwatches .sw').forEach(b=>b.classList.toggle('sel',b.dataset.col.toLowerCase()===S.cfg.accent.toLowerCase()));
}
function selectPart(key,id,def){
  ensureAudio();
  if(!isOwned(key,id,def)){
    if(save.scrap<def.cost){ toast(`Not enough scrap for ${def.label} (${def.cost}). Earn more in the ring.`); return; }
    save.scrap-=def.cost; save.owned[key+':'+id]=true; persist();
    toast(`${def.label} fitted. −${def.cost} scrap.`); playClick();
    populateOptions(); // refresh cost badges
  } else playClick();
  S.cfg[key]=id; persist();
  refreshSelections(); refreshShowcase(); updateStatsPanel();
}
let rebuildTimer=null;
function debounceRebuild(){ clearTimeout(rebuildTimer); rebuildTimer=setTimeout(()=>{ refreshShowcase(); },110); }

const STAT_DEFS=[['Power','power'],['Acceleration','accel'],['Top speed','speed'],['Handling','handling'],['Armor','armor'],['Durability','durability']];
export function buildStatBars(){
  $('statBars').innerHTML=STAT_DEFS.map(([label,key])=>`
    <div class="statRow"><span>${label}</span><div class="bar"><div class="fill" id="fill-${key}" style="width:50%"></div></div><span class="val" id="val-${key}">0</span></div>`).join('');
}
function barColor(_v){ return '#e8641b'; }
export function updateStatsPanel(){
  const st=computeStats(S.cfg);
  const [cls,clsSub]=weightClass(S.cfg,st);
  $('carClass').innerHTML=`${(S.cfg.name||'Your car').toUpperCase()}<small>${cls} class · ${clsSub}</small>`;
  $('specMass').innerHTML=`${st.massKg.toLocaleString()} <em>kg</em>`;
  $('specHp').innerHTML=`${st.hp} <em>HP</em>`;
  $('specDrive').innerHTML=st.driveLabel;
  $('specTop').innerHTML=`${Math.round(st.topSpeedMS*2.237)} <em>MPH</em>`;
  for(const [,key] of STAT_DEFS){
    const v=st[key];
    const f=$('fill-'+key), t=$('val-'+key);
    if(f){ f.style.width=v+'%'; f.style.background=barColor(v); }
    if(t) t.textContent=v;
  }
  const cond=100-Math.round(save.lastDamage||0);
  $('condBar').style.width=cond+'%';
  $('condBar').style.background=barColor(cond);
  $('condVal').textContent=cond+'%';
  const cost=Math.round((save.lastDamage||0)*4);
  const btn=$('repairBtn');
  if(!save.lastDamage){ btn.textContent='Repair'; btn.disabled=true; $('repairHint').textContent='Your car is undamaged.'; }
  else{
    btn.textContent=`Repair — ${cost} scrap`;
    btn.disabled=save.scrap<cost;
    $('repairHint').textContent=save.scrap<cost?'Not enough scrap. Earn more in the ring.':`Last race left the car at ${cond}%. Repair before the next race.`;
  }
  $('scrapAmt').textContent=save.scrap.toLocaleString();
  refreshBuildSummary();
}

export function wireGarageUI(hooks={}){ builderHooks = hooks;
  $('colorInput').value=S.cfg.color;
  $('colorInput').addEventListener('input',e=>{ S.cfg.color=e.target.value; persist(); refreshSelections(); debounceRebuild(); });
  $('nameInput').value=S.cfg.name||'';
  $('nameInput').addEventListener('input',e=>{ const clean=e.target.value.replace(/[<>]/g,'').toUpperCase().slice(0,14); S.cfg.name=clean; if(e.target.value!==clean) e.target.value=clean; persist(); updateStatsPanel(); });
  $('numInput').value=S.cfg.number||'';
  $('numInput').addEventListener('input',e=>{ S.cfg.number=e.target.value.replace(/[^0-9a-z]/gi,'').toUpperCase().slice(0,3); persist(); debounceRebuild(); });
  $('rustRange').value=S.cfg.rust; $('rustVal').textContent=S.cfg.rust;
  $('rustRange').addEventListener('input',e=>{ S.cfg.rust=+e.target.value; $('rustVal').textContent=S.cfg.rust; persist(); debounceRebuild(); });
  $('repairBtn').addEventListener('click',()=>{
    const cost=Math.round((save.lastDamage||0)*4);
    if(save.scrap<cost||!save.lastDamage) return;
    save.scrap-=cost; save.lastDamage=0; persist(); ensureAudio(); playClick();
    toast(`Repaired. −${cost} scrap.`); updateStatsPanel();
  });
  $('oppOpts').querySelectorAll('.segBtn').forEach(b=>{
    b.classList.toggle('sel',+b.dataset.n===S.opponents);
    b.addEventListener('click',()=>{ S.opponents=+b.dataset.n; save.opponents=S.opponents; persist();
      $('oppOpts').querySelectorAll('.segBtn').forEach(x=>x.classList.toggle('sel',x===b)); playClick(); });
  });
  $('startBtn').addEventListener('click',()=>{ ensureAudio(); playClick(); builderHooks.onStartDerby && builderHooks.onStartDerby(); });
  $('soundBtn').addEventListener('click',()=>{ ensureAudio(); builderHooks.onToggleSound && builderHooks.onToggleSound(); });
  $('helpBtn').addEventListener('click',()=>{ $('helpModal').classList.remove('hidden'); ensureAudio(); playClick(); });
  $('helpClose').addEventListener('click',()=>{ $('helpModal').classList.add('hidden'); playClick(); });
  $('rematchBtn').addEventListener('click',()=>{ $('resultsModal').classList.add('hidden'); ensureAudio(); builderHooks.onStartDerby && builderHooks.onStartDerby(); });
  $('garageBtn').addEventListener('click',()=>{ builderHooks.onExitToGarage && builderHooks.onExitToGarage(); });
  // Panel collapse + Hide UI: classes on #garageUI drive the CSS (in-memory only).
  const garageUI=$('garageUI');
  const bindCollapse=(btnId,railId,cls)=>{
    const btn=$(btnId), rail=$(railId); if(!btn||!rail) return;
    const sync=()=>{ const open=!garageUI.classList.contains(cls);
      btn.setAttribute('aria-expanded',String(open)); rail.setAttribute('aria-expanded',String(open)); };
    btn.addEventListener('click',()=>{ garageUI.classList.toggle(cls); sync(); playClick(); });
    rail.addEventListener('click',()=>{ garageUI.classList.remove(cls); sync(); playClick(); });
    sync();
  };
  bindCollapse('builderCollapseBtn','builderRail','builderCollapsed');
  bindCollapse('statsCollapseBtn','statsRail','statsCollapsed');
  const hideBtn=$('hideUiBtn'), showBtn=$('showUiBtn');
  const syncUiBtns=()=>{ const hidden=garageUI.classList.contains('uiHidden');
    hideBtn?.setAttribute('aria-expanded',String(!hidden));
    showBtn?.setAttribute('aria-expanded',String(hidden)); };
  const toggleUiHidden=()=>{ garageUI.classList.toggle('uiHidden'); syncUiBtns(); ensureAudio(); playClick(); };
  hideBtn?.addEventListener('click',toggleUiHidden);
  showBtn?.addEventListener('click',toggleUiHidden);
  syncUiBtns();
  // H hides the garage UI only (racing uses H for the horn, see input.js/main.js).
  addEventListener('keydown',e=>{
    if(e.code!=='KeyH'||e.repeat||S.mode!=='garage') return;
    const t=e.target;
    if(t&&/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName||'')) return; // don't steal typing
    toggleUiHidden();
  });
  addEventListener('pointerdown',()=>ensureAudio(),{once:true});
}

export function bindBuilderTabs(){
  const tabs=[...document.querySelectorAll('.btab')];
  if(!tabs.length) return;
  const activate=(btn,{focus=false,clickSound=true}={})=>{
    tabs.forEach(b=>{
      const on=b===btn;
      b.classList.toggle('sel',on);
      b.setAttribute('aria-selected',String(on));
      b.tabIndex=on?0:-1; // roving tabindex for the tablist
    });
    const tab=btn.dataset.tab;
    document.querySelectorAll('#builderPanel .sect').forEach(s=>{ s.classList.toggle('hideSect', tab!=='all' && s.dataset.group!==tab); });
    if(focus) btn.focus();
    if(clickSound) playClick();
  };
  tabs.forEach((btn,i)=>{
    btn.addEventListener('click',()=>activate(btn));
    btn.addEventListener('keydown',e=>{
      if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft') return;
      e.preventDefault();
      const dir=e.key==='ArrowRight'?1:-1;
      activate(tabs[(i+dir+tabs.length)%tabs.length],{focus:true});
    });
  });
  // Sync initial tab without sound/focus.
  activate(tabs.find(b=>b.classList.contains('sel'))||tabs[0],{clickSound:false});
}
export function bindRandomBuild(){
  const el = $('randomBtn'); if(!el) return;
  el.addEventListener('click', ()=>{
    const cats = [['body',BODIES],['engine',ENGINES],['drive',DRIVES],['front',BUMPERS_F],['rear',BUMPERS_R],['cage',CAGES],['tires',TIRES]];
    for(const [key,defs] of cats){
      const owned = Object.entries(defs).filter(([,d])=>isOwned(key, Object.keys(defs).find(k=>defs[k]===d), d));
      const pool = owned.length? owned : Object.entries(defs);
      S.cfg[key] = pool[Math.floor(Math.random()*pool.length)][0];
    }
    persist(); refreshSelections(); refreshShowcase(); updateStatsPanel(); playClick();
    toast('Random build fitted.');
  });
}
export function bindPanelToggle(){
  const el = $('panelToggle'); if(!el) return;
  el.addEventListener('click', ()=>{ const hidden=$('garageUI').classList.toggle('statsHidden'); el.setAttribute('aria-expanded',String(!hidden)); playClick(); });
}
export function refreshBuildSummary(){
  const el = $('buildSummary'); if(!el) return;
  const c = S.cfg;
  el.innerHTML = [BODIES[c.body].label, ENGINES[c.engine].label, DRIVES[c.drive].label, BUMPERS_F[c.front].label, BUMPERS_R[c.rear].label, CAGES[c.cage].label, TIRES[c.tires].label]
    .map(x=>'<span>'+x+'</span>').join('');
}
