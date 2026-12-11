import * as THREE from 'three';
// Tiny helpers: math, DOM lookup, and a seeded RNG.
export const $: (id: string) => HTMLElement | null = id => document.getElementById(id);
export const clamp = (v: number,a: number,b: number): number => Math.max(a,Math.min(b,v));
export const lerp = (a: number,b: number,t: number): number => a+(b-a)*t;
export const rand = (a: number,b: number): number => a+Math.random()*(b-a);
export const V3 = (x: number,y: number,z: number): THREE.Vector3 => new THREE.Vector3(x,y,z);

export function seededRand(seed: number): () => number { let s=seed>>>0; return ()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296; }; }
export function ordinal(n: number): string { return n+(['th','st','nd','rd'][((n%100)>10&&(n%100)<14)?0:Math.min(n%10,4)]||'th'); }
