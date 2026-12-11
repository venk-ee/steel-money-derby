import * as THREE from 'three';
// Tiny helpers: math, DOM lookup, and a seeded RNG.
export const $ = id => document.getElementById(id);
export const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
export const lerp = (a,b,t)=>a+(b-a)*t;
export const rand = (a,b)=>a+Math.random()*(b-a);
export const V3 = (x,y,z)=>new THREE.Vector3(x,y,z);

export function seededRand(seed){ let s=seed>>>0; return ()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296; }; }
export function ordinal(n){ return n+(['th','st','nd','rd'][((n%100)>10&&(n%100)<14)?0:Math.min(n%10,4)]||'th'); }
