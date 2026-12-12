import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export interface PostStack {
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
  setScene: (scene: THREE.Scene) => void;
  setSize: (w: number, h: number) => void;
  setPixelRatio: (pr: number) => void;
}

// Grade pass: filmic teal/orange split-tone, gentle S-curve, grain, vignette.
// Operates in linear HDR (before OutputPass applies ACES tone mapping + sRGB),
// so the S-curve preserves values above 1.0 (bloom/lights) untouched.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uGrain: { value: 0.008 },
    uVignette: { value: 0.38 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;

      // Gentle S-curve on the display range; HDR excess above 1.0 passes through.
      vec3 clamped = clamp(c, 0.0, 1.0);
      c = mix(clamped, smoothstep(0.0, 1.0, clamped), 0.25) + max(c - 1.0, 0.0);

      // Desaturate ~12%.
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, vec3(lum), 0.12);

      // Split-tone: teal shadows -> warm highlights, by luminance.
      lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 tint = mix(vec3(0.92, 1.0, 1.05), vec3(1.06, 0.99, 0.9),
                      smoothstep(0.05, 0.85, lum));
      c *= tint;

      // Vignette: darken corners only, centre untouched.
      vec2 d = (vUv - 0.5) * vec2(1.3, 1.0);
      c *= 1.0 - uVignette * smoothstep(0.45, 0.95, length(d));

      // Static film grain (no per-frame re-roll, so no flicker).
      vec2 cell = floor(vUv * vec2(1280.0, 720.0));
      c += (hash(cell) - 0.5) * uGrain;

      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }
  `,
};

export function createPostStack(renderer: THREE.WebGLRenderer, { enabled = true }: { enabled?: boolean } = {}): PostStack {
  if (!enabled) {
    // ?lowfx path: zero composer cost, identical to a direct render.
    return {
      render(scene, camera) { renderer.render(scene, camera); },
      setScene() {},
      setSize() {},
      setPixelRatio() {},
    };
  }

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  const size = renderer.getSize(new THREE.Vector2());
  composer.setSize(size.x, size.y);

  // Scene/camera are bound per-frame in render() (and via setScene), since
  // this stack is created before any particular scene is chosen.
  const renderPass = new RenderPass(null as unknown as THREE.Scene, null as unknown as THREE.Camera);
  composer.addPass(renderPass);

  // Threshold 1.0 (was .82): BEFORE screenshots showed bright diffuse (spot pools, gold paint,
  // garage floor lines) crossing .82 and blooming into a transient white blob in arena view.
  // Lamp heads (HDR ~2.2) and neon cores still exceed 1.0, so intentional glow survives.
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.30, 0.55, 1.0);
  composer.addPass(bloomPass);

  const gradePass = new ShaderPass(GradeShader);
  composer.addPass(gradePass);

  composer.addPass(new OutputPass());

  let currentScene: THREE.Scene | null = null;
  const _size = new THREE.Vector2();

  function setScene(scene: THREE.Scene) {
    if (scene === currentScene) return;
    currentScene = scene;
    renderPass.scene = scene;
  }

  function setSize(w: number, h: number) {
    composer.setSize(w, h); // propagates to bloom via composer
  }

  function setPixelRatio(pr: number) {
    composer.setPixelRatio(pr);
  }

  // renderer.ts already resizes the canvas on window resize and registered
  // its listener first (createRendererAndCamera runs before this stack), so
  // renderer.getSize() is current by the time this listener fires.
  addEventListener('resize', () => {
    renderer.getSize(_size);
    setSize(_size.x, _size.y);
  });

  function render(scene: THREE.Scene, camera: THREE.Camera) {
    setScene(scene);
    if (renderPass.camera !== camera) renderPass.camera = camera;
    gradePass.uniforms.uTime.value = performance.now() * 0.001;
    composer.render();
  }

  return { render, setScene, setSize, setPixelRatio };
}
