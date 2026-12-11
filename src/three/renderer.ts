import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Renderer/camera setup and studio-environment (PMREM) assignment.
let activeRenderer: THREE.WebGLRenderer | null = null;
let envDisabled = false; // set from ?lowfx in createRendererAndCamera: skip the PMREM cost entirely
// Scene modules evaluate before createRendererAndCamera() runs, so env
// requests made that early queue here and flush once a renderer exists.
const pendingEnv = new Map<THREE.Scene, number>();

export function isLowFx(): boolean {
  return new URLSearchParams(location.search).has('lowfx');
}

function studioEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture | null {
  let pmrem: THREE.PMREMGenerator | null = null;
  try {
    pmrem = new THREE.PMREMGenerator(renderer);
    return pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  } catch {
    return null; // Env reflections are polish; never block boot on PMREM failure.
  } finally {
    pmrem?.dispose();
  }
}

function assignStudioEnv(scene: THREE.Scene, intensity: number, tex: THREE.Texture | null) {
  if (tex) scene.environment = tex;
  // Absent on r160, so per-material envMapIntensity carries the balance for now.
  if ('environmentIntensity' in scene) (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = intensity;
}

function flushPendingEnv() {
  if (envDisabled) { pendingEnv.clear(); return; }
  if (!pendingEnv.size || !activeRenderer) return;
  const tex = studioEnvTexture(activeRenderer);
  pendingEnv.forEach((intensity, scene) => assignStudioEnv(scene, intensity, tex));
  pendingEnv.clear();
}

export function applyStudioEnvironment(scene: THREE.Scene | null, intensity = 1) {
  if (!scene || envDisabled) return;
  if (!activeRenderer) { pendingEnv.set(scene, intensity); return; }
  assignStudioEnv(scene, intensity, studioEnvTexture(activeRenderer));
}

export function createRendererAndCamera(): { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera } {
  const lowFx = isLowFx();
  const renderer = new THREE.WebGLRenderer({ antialias: !lowFx, powerPreference: lowFx ? 'low-power' : 'high-performance' });
  // Cap below 2x: fill cost drops sharply with little visible loss at 1.75x.
  renderer.setPixelRatio(lowFx ? 1 : Math.min(devicePixelRatio, 1.75));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !lowFx;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  document.getElementById('sceneWrap')!.appendChild(renderer.domElement);

  // Near 0.3 (far stays 600: stars r=280 / moon ~260 stay inside) tightens depth precision against z-fighting.
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 600);
  camera.position.set(8.5, 4.2, 9.5);

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  activeRenderer = renderer;
  envDisabled = lowFx;
  flushPendingEnv();

  return { renderer, camera };
}
