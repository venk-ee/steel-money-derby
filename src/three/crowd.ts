import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ARENA } from '../core/parts';
// 3D crowd: Blender chunk (tools/blender/make_crowd.py) cloned onto the grandstand and trackside,
// with a whole-chunk bob plus per-figure vertex-shader bob/sway. Chunk origin sits on the front tier
// top in stand-local coords: row feet at y = 1.15 / 2.2 / 3.25 / 4.3, z = 0 / -2.1 / -4.2 / -6.3.
// If the GLB fails to load, the crowd texture plane remains.
interface CrowdChunk {
  obj: THREE.Object3D;
  baseY: number;
  phase: number;
  uTimes: { value: number }[];
}
interface CrowdSpot { x: number; y: number; z: number; ry: number; }
const chunks: CrowdChunk[] = []; // { obj, baseY, phase, uTimes: [{ value }] }
let chunkScenePromise: Promise<THREE.Object3D> | null = null; // cached so grandstand/trackside share one download
let grandstandStarted = false;
let tracksideStarted = false;
let chunkSeq = 0; // distinct shader/bob phase per placed clone

function loadChunkScene() {
  if (!chunkScenePromise) {
    chunkScenePromise = new Promise((resolve, reject) => {
      new GLTFLoader().load('assets/crowd/crowd_chunk.glb',
        gltf => resolve(gltf.scene), undefined, reject);
    });
  }
  return chunkScenePromise;
}

// Per-figure motion in the merged mesh: shader cells are centred on figures (columns 2.0 m apart at odd x,
// rows 2.1 m apart in z via the +1.05 offset) with cell half-widths 1.0 m / 1.05 m vs figure half-width ~0.44 m
// and half-depth ~0.25 m, so no cell boundary cuts a figure. Mask keys off height above the row base (1.05 m/row).
const DISPLACE = `
{
  vec2 cell = vec2(floor(position.x / 2.0), floor((position.z + 1.05) / 2.1));
  float hash = fract(sin(cell.x * 127.1 + cell.y * 311.7) * 43758.5453123);
  float mask = smoothstep(0.0, 0.9, transformed.y + cell.y * 1.05);
  float ph = hash * 6.2831853 + uPhase;
  transformed.y += 0.06 * mask * sin(uTime * 2.3 + ph);
  transformed.x += 0.02 * mask * sin(uTime * 1.7 + ph * 1.37);
  transformed.z += 0.02 * mask * cos(uTime * 1.9 + ph * 0.91);
}`;

function patchCrowdMaterial(mat: THREE.Material, phase: number, chunk: CrowdChunk) {
  if (mat.userData.crowdPatched) return; // one patch per material instance
  mat.userData.crowdPatched = true;
  const uTime = { value: 0 };
  const uPhase = { value: phase };
  chunk.uTimes.push(uTime);
  mat.onBeforeCompile = shader => {
    // shader.uniforms.uTime is this same uTime object, so updateCrowd driving
    // chunk.uTimes also drives the compiled program's uniform.
    shader.uniforms.uTime = uTime;
    shader.uniforms.uPhase = uPhase;
    shader.vertexShader = 'uniform float uTime;\nuniform float uPhase;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n' + DISPLACE);
  };
  mat.customProgramCacheKey = () => 'crowd-displace-v1';
}

// Geometry stays shared across clones; materials are cloned per chunk so
// each clone gets its own uPhase (and uTime uniform objects).
function prepareChunk(root: THREE.Object3D, phase: number, chunk: CrowdChunk) {
  const bySource = new Map<THREE.Material, THREE.Material>();
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true; mesh.receiveShadow = true;
    const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const mapped = srcMats.map(m => {
      if (!m) return m;
      if (!bySource.has(m)) {
        const c = m.clone();
        patchCrowdMaterial(c, phase, chunk);
        bySource.set(m, c);
      }
      return bySource.get(m)!;
    });
    mesh.material = Array.isArray(mesh.material) ? mapped : mapped[0];
    // Clones land after the arena night-env pass; .4 keeps figures in the night range without going flat.
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
      if ((m as THREE.MeshStandardMaterial)?.isMeshStandardMaterial) (m as THREE.MeshStandardMaterial).envMapIntensity = .4;
  });
}

function placeChunks(src: THREE.Object3D, parent: THREE.Object3D, spots: CrowdSpot[]) {
  for (const spot of spots) {
    const phase = chunkSeq++ * 1.7;
    const c = src.clone(true);
    const chunk: CrowdChunk = { obj: c, baseY: spot.y, phase, uTimes: [] };
    prepareChunk(c, phase, chunk);
    c.position.set(spot.x, spot.y, spot.z);
    c.rotation.y = spot.ry;
    parent.add(c);
    chunks.push(chunk);
  }
}

const figurePromises: Record<string, Promise<THREE.Object3D>> = {}; // cached per kind, same one-download pattern as the chunk above
const FAN_PALETTE: [number, number][] = [ // [shirt, pants] muted pairs: foreground figures must not out-shout the floodlights
  [0xb3392e, 0x2b3442], [0x2e5fa3, 0x3a3f47], [0xd9a527, 0x4a3520], [0x3a7d44, 0x22262e],
  [0xe8e2d2, 0x5b4a68], [0x8f4a2f, 0x2e4a3a], [0x4a6b8a, 0x191c22],
];
function loadFigureScene(kind: string) {
  if (!figurePromises[kind]) figurePromises[kind] = new Promise((resolve, reject) => {
    new GLTFLoader().load(`assets/web/crowd/man_${kind}_static.glb`,
      gltf => resolve(gltf.scene), undefined, reject);
  });
  return figurePromises[kind];
}

// Foreground detail the merged chunk can't give (faces, hair, clapping hands): Blender-baked 1.7 m figures
// interleaved between chunk columns on the trackside row-0 line (chunk figures sit at odd x, these at even x,
// 1 m clear of the nearest). Static: chunk bob/shader does not apply.
function placeBakedFans(parent: THREE.Object3D) {
  Promise.allSettled([loadFigureScene('clapping'), loadFigureScene('idle')]).then(([clap, idle]) => {
    const scenes = { clapping: (clap as PromiseFulfilledResult<THREE.Object3D>).value, idle: (idle as PromiseFulfilledResult<THREE.Object3D>).value }; // a failed kind just skips its spots
    for (let i = 0; i < 13; i++) {
      const src = scenes[i % 2 ? 'idle' : 'clapping'];
      if (!src) continue;
      const fan = src.clone(true);
      const [shirt, pants] = FAN_PALETTE[i % FAN_PALETTE.length];
      fan.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
        const swap = (m: THREE.Material) => {
          const stdM = m as THREE.MeshStandardMaterial;
          if (!stdM?.isMeshStandardMaterial) return m;
          const n = stdM.name?.toLowerCase();
          if (n?.includes('shirt') || n?.includes('pants')) { // clone only what we tint, per figure
            const c = stdM.clone();
            c.color.set(n!.includes('shirt') ? shirt : pants);
            c.roughness = .85; c.envMapIntensity = .4;
            return c;
          }
          stdM.envMapIntensity = .4; // shared skin/hair/etc: one-value night env, safe to repeat
          return m;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      });
      fan.position.set(-24 + i * 4, 0, ARENA.hd+5.5);
      fan.rotation.y = Math.PI + (((i * 7) % 5) - 2) * .1; // file faces +Z; trackside faces -Z into arena, ±.2 jitter by index
      parent.add(fan);
    }
  });
}

export function initCrowd(parent: THREE.Object3D) {
  if (grandstandStarted || !parent) return;
  grandstandStarted = true;
  loadChunkScene().then(src => {
    // The flat texture sheet slants in front of the tiers and would hide the 3D figures.
    const flat = parent.getObjectByName('crowdTexturePlane');
    if (flat) flat.visible = false;
    // Three clones spread across the 72m stand at 24m spacing (12 figures per row each).
    placeChunks(src, parent, [-24, 0, 24].map(x => ({ x, y: 1.15, z: 0, ry: 0 })));
  }, () => { /* silent fallback: texture crowd stays */ });
}

export function initTracksideCrowd(parent: THREE.Object3D) {
  if (tracksideStarted || !parent) return;
  tracksideStarted = true;
  // South fence (z ~ hd+4.5): row 0 sits just behind it at z=hd+5.5, feet on the
  // outer ground. Rotating PI turns the chunk to face -Z into the arena and
  // sends its rows ascending toward +Z — away from the track — as intended.
  placeBakedFans(parent); // independent loader: baked fans land even if the chunk fails
  loadChunkScene().then(src => {
    placeChunks(src, parent, [-24, 0, 24].map(x => ({ x, y: 0, z: ARENA.hd+5.5, ry: Math.PI })));
  }, () => { /* silent fallback: no trackside crowd */ });
}

export function updateCrowd(t: number) {
  for (const c of chunks) {
    // Kept small: the per-figure shader bob carries the motion; a bigger chunk bob
    // would skate feet through the tiers.
    c.obj.position.y = c.baseY + Math.sin(t * 2.2 + c.phase) * 0.015;
    for (const u of c.uTimes) u.value = t;
  }
}
