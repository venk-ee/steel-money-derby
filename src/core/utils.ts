import * as THREE from 'three';
// Tiny helpers: math, DOM lookup, and a seeded RNG.
//
// Seeded episodes: if the URL has ?seed=<int>, replace Math.random with a
// mulberry32 stream at module init (this module is imported before the
// garage/arena scenery builds that call rand() at load). Without ?seed,
// Math.random is left untouched and human play is unchanged.
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Re-seeds the global Math.random stream (used by ?seed= and ?debug reseed()).
export function reseedRandom(seed: number): void {
  const next = mulberry32(Math.trunc(seed));
  Math.random = () => next();
}
try {
  if (typeof location !== 'undefined') {
    const raw = new URLSearchParams(location.search).get('seed');
    if (raw !== null && /^-?\d+$/.test(raw.trim())) reseedRandom(parseInt(raw.trim(), 10));
  }
} catch { /* no location (tests/headless): keep native Math.random */ }
export const $: (id: string) => HTMLElement | null = id => document.getElementById(id);
export const clamp = (v: number,a: number,b: number): number => Math.max(a,Math.min(b,v));
export const lerp = (a: number,b: number,t: number): number => a+(b-a)*t;
export const rand = (a: number,b: number): number => a+Math.random()*(b-a);
export const V3 = (x: number,y: number,z: number): THREE.Vector3 => new THREE.Vector3(x,y,z);

export function seededRand(seed: number): () => number { let s=seed>>>0; return ()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296; }; }
export function ordinal(n: number): string { return n+(['th','st','nd','rd'][((n%100)>10&&(n%100)<14)?0:Math.min(n%10,4)]||'th'); }
