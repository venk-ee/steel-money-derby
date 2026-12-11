import { clamp, rand } from '../core/utils';
import { save, persist } from '../core/save';
// Most sound is synthesized here; recorded impact samples (below) are layered
// in when decoded. Callers pass an intensity in 0..1 (already scaled by impact
// size and rough distance).
// Optional trailing arguments on the impact sounds: distance in metres (for
// darkening distant hits) and pan in -1..1 (camera-relative, 0 = centre).
interface EngineNodes {
  o1: OscillatorNode; o2: OscillatorNode; o3: OscillatorNode;
  g: GainNode; f: BiquadFilterNode; g1: GainNode; g2: GainNode; g3: GainNode;
  raspSrc: AudioBufferSourceNode; raspFilter: BiquadFilterNode; raspGain: GainNode;
  lfo: OscillatorNode; lfoGain: GainNode; lfoFreq1: GainNode; lfoFreq2: GainNode;
  prevThr: number; prevLoad: number; lastBackfire: number;
}
interface SkidNodes {
  src: AudioBufferSourceNode; f: BiquadFilterNode; g: GainNode; f2: BiquadFilterNode; g2: GainNode;
}
interface CrowdNodes {
  src: AudioBufferSourceNode; g: GainNode; lfo: OscillatorNode;
}
interface SpatialChain {
  input: GainNode;
  nodes: AudioNode[];
}
interface NoiseBurstOptions {
  type: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
  peak: number;
  dur: number;
  rate?: number;
  delay?: number;
}
type GateName = 'crunch' | 'thud' | 'glass' | 'horn';
type SampleCat = 'crash' | 'thud' | 'glass' | 'side' | 'deep' | 'scrape';

let AC: AudioContext | null = null, masterGain: GainNode | null = null, engineNodes: EngineNodes | null = null, crowdNodes: CrowdNodes | null = null, skidNodes: SkidNodes | null = null, noiseBuf: AudioBuffer | null = null;
const gates: Record<GateName, { t: number; v: number }> = { crunch: { t: 0, v: 0 }, thud: { t: 0, v: 0 }, glass: { t: 0, v: 0 }, horn: { t: 0, v: 0 } };
let impactEnds: number[] = []; // end times of recent impact voices, for the concurrency cap
// Recorded impact samples (public/assets/audio/, served at assets/audio/;
// trimmed CC0 recordings; see ASSETS.md). Decoded lazily after the context
// exists; until then, and if a file fails to load, the synthesized layers
// below play on their own.
const sampleBank: { crash: AudioBuffer[]; thud: AudioBuffer[]; glass: AudioBuffer[]; side: AudioBuffer[]; deep: AudioBuffer[]; scrape: AudioBuffer[] } = { crash: [], thud: [], glass: [], side: [], deep: [], scrape: [] };
// Debug counters for playImpactSound (exposed via getAudioDebugState).
const impactPlayed: Record<string, number> = {};
let lastImpact: { cat: string; pan: number | null; zone: string | null } | null = null;
let crashLight: AudioBuffer | null = null, samplesPromise: Promise<void> | null = null, samplesDone = false;
const SAMPLE_FILES: [SampleCat, string][] = [
  ['crash', 'assets/audio/crash-01.mp3'],
  ['crash', 'assets/audio/crash-02.mp3'],
  ['crash', 'assets/audio/crash-03.mp3'],
  ['crash', 'assets/audio/crash-light.mp3'],
  ['thud', 'assets/audio/thud-01.mp3'],
  ['thud', 'assets/audio/thud-02.mp3'],
  ['glass', 'assets/audio/glass-01.mp3'],
  ['side', 'assets/audio/side-01.mp3'],
  ['side', 'assets/audio/side-02.mp3'],
  ['deep', 'assets/audio/deep-01.mp3'],
  ['deep', 'assets/audio/deep-02.mp3'],
  ['scrape', 'assets/audio/scrape-01.mp3'],
  ['scrape', 'assets/audio/scrape-02.mp3'],
];

// A retrigger inside the window is allowed only when the new hit is clearly
// louder than the last one played; otherwise the first (softer) hit would win.
function gate(name: GateName, v: number, windowMs: number): boolean {
  const g = gates[name], now = performance.now();
  if (now - g.t < windowMs && v <= g.v + 0.08) return false;
  g.t = now; g.v = v; return true;
}

// Cap simultaneous impact voices so pile-ups cannot stack into clipping.
function voiceSlot(v: number, dur: number): boolean {
  const t = AC!.currentTime;
  impactEnds = impactEnds.filter(e => e > t);
  if (impactEnds.length >= 6 && v < 0.65) return false;
  impactEnds.push(t + dur);
  return true;
}

// Gain envelope: short attack ramp (avoids the click of an instant peak),
// then exponential decay. Never ramps to exactly zero (avoids clicks).
function envGain(t: number, peak: number, dur: number, attack: number = 0.003): GainNode {
  const g = AC!.createGain();
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(Math.max(peak, 0.001), t + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  return g;
}

function hookEnd(src: AudioScheduledSourceNode, nodes: AudioNode[]): void {
  src.onended = () => { for (const n of nodes) { try { n.disconnect(); } catch {} } };
}

// Pitched partial with soft attack and exp decay (metal/glass ring).
function ping(freq: number, peak: number, dur: number, type: OscillatorType, t: number, dest: AudioNode | null): void {
  const o = AC!.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = envGain(t, peak, dur, 0.002);
  o.connect(g); g.connect(dest || masterGain!);
  o.start(t); o.stop(t + dur + 0.02);
  hookEnd(o, [o, g]);
}

// Filtered noise burst. freqEnd, when set, sweeps the filter down over the
// burst (bright at contact, dark as the energy dies).
function noiseBurst({ type, freq, freqEnd, q = 0.7, peak, dur, rate = 1, delay = 0 }: NoiseBurstOptions, t: number, dest: AudioNode | null): void {
  const start = t + delay;
  const src = AC!.createBufferSource(); src.buffer = noiseBuf; src.playbackRate.value = rate;
  const f = AC!.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, start + dur);
  const g = envGain(start, peak, dur, 0.002);
  src.connect(f); f.connect(g); g.connect(dest || masterGain!);
  src.start(start, rand(0, 1.2)); src.stop(start + dur + 0.05);
  hookEnd(src, [src, f, g]);
}

// Low sine thump with a pitch drop, the felt body of an impact.
function toneDrop(dest: AudioNode | null, t: number, f0: number, f1: number, peak: number, dur: number): void {
  const o = AC!.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.8);
  const g = envGain(t, peak, dur, 0.004);
  o.connect(g); g.connect(dest || masterGain!);
  o.start(t); o.stop(t + dur + 0.03);
  hookEnd(o, [o, g]);
}

// Per-hit output chain: gain -> distance lowpass -> stereo pan -> master.
// Returns null when no spatial arguments were given (connect to masterGain).
function spatialChain(distM: number | undefined, pan: number | undefined): SpatialChain | null {
  if (distM == null && pan == null) return null;
  const g = AC!.createGain();
  const f = AC!.createBiquadFilter(); f.type = 'lowpass';
  f.frequency.value = distM == null ? 18000 : clamp(20000 / (1 + Math.max(distM, 0) / 18), 900, 18000);
  g.connect(f);
  const nodes: AudioNode[] = [g, f]; let tail: AudioNode = f;
  if ((AC! as { createStereoPanner?: AudioContext['createStereoPanner'] }).createStereoPanner) {
    const p = AC!.createStereoPanner(); p.pan.value = clamp(pan || 0, -1, 1);
    f.connect(p); tail = p; nodes.push(p);
  }
  tail.connect(masterGain!);
  return { input: g, nodes };
}

function scheduleCleanup(chain: SpatialChain | null, seconds: number): void {
  if (!chain) return;
  setTimeout(() => { for (const n of chain.nodes) { try { n.disconnect(); } catch {} } }, seconds * 1000 + 250);
}

// Fetch and decode the recorded impact samples one at a time. Called only
// after AC exists (every ensureAudio call site is a user gesture).
function loadSamples(): Promise<void> | null {
  if (samplesPromise || !AC) return samplesPromise;
  samplesPromise = (async () => {
    for (const [cat, file] of SAMPLE_FILES) {
      try {
        const r = await fetch(file);
        if (!r.ok) continue;
        const buf = await AC!.decodeAudioData(await r.arrayBuffer());
        if (file.endsWith('crash-light.mp3')) crashLight = buf;
        else sampleBank[cat].push(buf);
      } catch {}
    }
    samplesDone = true;
  })();
  return samplesPromise;
}

// Play one recorded sample (random variant; soft hits prefer the light crash).
// Returns false when nothing is decoded yet, so callers fall back to synth.
function playSample(cat: SampleCat, v: number, t: number, dest: AudioNode | null): boolean {
  let buf: AudioBuffer | null = null;
  if (cat === 'crash' && v < 0.4 && crashLight) buf = crashLight;
  else if (sampleBank[cat].length) buf = sampleBank[cat][Math.floor(rand(0, sampleBank[cat].length))];
  if (!buf) return false;
  const src = AC!.createBufferSource(); src.buffer = buf;
  const rate = rand(0.92, 1.07); src.playbackRate.value = rate;
  const g = AC!.createGain();
  g.gain.value =
    cat === 'glass' ? 0.3 + v * 0.55 :
    cat === 'side' ? 0.45 + v * 0.6 :
    cat === 'deep' ? 0.55 + v * 0.75 :
    cat === 'scrape' ? 0.22 + v * 0.35 :
    0.5 + v * 0.75;
  src.connect(g); g.connect(dest || masterGain!);
  const dur = buf.duration / rate;
  src.start(t); src.stop(t + dur + 0.03);
  hookEnd(src, [src, g]);
  return true;
}

export function ensureAudio(): void {
  if (AC) { if (AC.state === 'suspended') AC.resume(); loadSamples(); return; }
  try {
    AC = new (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)();
    masterGain = AC.createGain(); masterGain.gain.value = save.sound ? 0.9 : 0;
    // Gentle top shelf first (cuts harshness above 6.5 kHz), then a fast
    // limiter with a fixed makeup trim after it (the compressor adds its own
    // makeup gain, which would otherwise undo the limiting).
    const shelf = AC.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 6500; shelf.gain.value = -4;
    const comp = AC.createDynamicsCompressor();
    comp.threshold.value = -6; comp.knee.value = 6; comp.ratio.value = 12;
    comp.attack.value = 0.001; comp.release.value = 0.25;
    const trim = AC.createGain(); trim.gain.value = 0.78;
    masterGain.connect(shelf); shelf.connect(comp); comp.connect(trim); trim.connect(AC.destination);
    // Two seconds of white noise, shared by every sound. The tail is blended
    // into the head so looped uses (engine rasp, skid, crowd) do not click
    // once per loop.
    noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const blend = 4096, head = d.length - blend;
    for (let i = 0; i < blend; i++) {
      const a = i / blend;
      d[head + i] = d[head + i] * (1 - a) + d[i] * a;
    }
    loadSamples();
  } catch {}
}

export function setSound(on: boolean): void {
  save.sound = on; persist();
  if (masterGain) masterGain.gain.setTargetAtTime(on ? 0.9 : 0, AC!.currentTime, 0.03);
  const lbl = on ? 'SOUND ON' : 'SOUND OFF';
  document.querySelectorAll('[data-sound-label]').forEach(el => { el.textContent = lbl; });
}

// Small state snapshot for headless/debug checks (no UI reads this).
export function getAudioDebugState(){
  if (!AC) return null;
  return {
    state: AC.state,
    impactVoices: impactEnds.filter(e => e > AC!.currentTime).length,
    engine: !!engineNodes, skid: !!skidNodes, crowd: !!crowdNodes,
    samples: { crash: sampleBank.crash.length, light: crashLight ? 1 : 0, thud: sampleBank.thud.length, glass: sampleBank.glass.length, side: sampleBank.side.length, deep: sampleBank.deep.length, scrape: sampleBank.scrape.length },
    samplesPending: !samplesDone,
    impactPlayed: { ...impactPlayed },
    lastImpact: lastImpact ? { ...lastImpact } : null,
  };
}

// Internal synth layers shared by playCrunch/playThud/playImpactSound.
// toneDrop is left to the caller (its tuning differs per zone); hfScale
// darkens the crunch recipe for side hits.
function crunchLayers(v: number, t: number, dest: AudioNode, sampled: boolean, hfScale: number = 1): void {
  if (sampled) {
    // The recording carries the crash; only debris ticks are added on hard hits.
    if (v > 0.55) for (let i = 0; i < 3; i++) noiseBurst({ type: 'bandpass', freq: rand(2000, 4500), q: 2, peak: 0.02 + v * 0.03, dur: 0.03, rate: rand(1.1, 1.6), delay: rand(0.08, 0.3) }, t, dest);
    return;
  }
  noiseBurst({ type: 'highpass', freq: 2800 * hfScale, peak: 0.08 + v * 0.26, dur: 0.045, rate: rand(1, 1.3) }, t, dest);
  const bright = 0.75 + v * 0.55, fc = rand(1500, 2300) * bright * hfScale;
  noiseBurst({ type: 'bandpass', freq: fc, freqEnd: fc * 0.32, q: 1.1, peak: 0.1 + v * 0.36, dur: 0.16 + v * 0.3, rate: rand(0.8, 1.15) }, t, dest);
  noiseBurst({ type: 'lowpass', freq: 1600 * hfScale, freqEnd: 140, peak: 0.08 + v * 0.28, dur: 0.25 + v * 0.35, rate: rand(0.5, 0.8) }, t, dest);
  const f0 = rand(650, 1050) * hfScale;
  for (const [ratio, g0, d0] of [[1, 0.09, 0.3], [2.02, 0.06, 0.21], [2.94, 0.04, 0.13], [4.1, 0.025, 0.08]]) {
    ping(f0 * ratio * rand(0.99, 1.01), v * g0 * (0.7 + 0.6 * v), d0 * (0.6 + 0.5 * v), 'sine', t, dest);
  }
  if (v > 0.3) {
    const n = 2 + Math.floor(v * 4);
    for (let i = 0; i < n; i++) {
      noiseBurst({ type: 'bandpass', freq: rand(2000, 4500), q: 2, peak: 0.02 + v * 0.035, dur: 0.03, rate: rand(1.1, 1.6), delay: rand(0.05, 0.3) }, t, dest);
    }
  }
}

function thudLayers(v: number, t: number, dest: AudioNode, sampled: boolean): void {
  if (sampled) return;
  noiseBurst({ type: 'lowpass', freq: 520, freqEnd: 110, peak: 0.12 + v * 0.36, dur: 0.3 + v * 0.3, rate: rand(0.45, 0.7) }, t, dest);
  if (v > 0.4) {
    for (let i = 0; i < 2; i++) {
      noiseBurst({ type: 'bandpass', freq: rand(300, 600), q: 1, peak: 0.03 + v * 0.04, dur: 0.05, rate: rand(0.5, 0.9), delay: rand(0.04, 0.14) }, t, dest);
    }
  }
}

// Layered car-hit sound: click transient, sub thump, sweeping crunch body,
// low rumble, a few quiet inharmonic metal modes, delayed debris ticks.
export function playCrunch(intensity: number, distM?: number, pan?: number): void {
  if (!AC || !save.sound) return;
  const v = clamp(intensity || 0, 0, 1);
  if (!gate('crunch', v, 55) || !voiceSlot(v, 1.0)) return;
  const t = AC.currentTime;
  const chain = spatialChain(distM, pan), dest = chain ? chain.input : masterGain!;
  scheduleCleanup(chain, 0.9);
  const sampled = playSample('crash', v, t, dest);
  toneDrop(dest, t, rand(105, 145), rand(32, 48), sampled ? 0.05 + v * 0.13 : 0.16 + v * 0.4, 0.18 + v * 0.14);
  crunchLayers(v, t, dest, sampled, 1);
}

// Wall/dirt hit: no metal modes, longer low tail, faint gravel ticks.
export function playThud(intensity: number, distM?: number, pan?: number): void {
  if (!AC || !save.sound) return;
  const v = clamp(intensity || 0, 0, 1);
  if (!gate('thud', v, 55) || !voiceSlot(v, 1.0)) return;
  const t = AC.currentTime;
  const chain = spatialChain(distM, pan), dest = chain ? chain.input : masterGain!;
  scheduleCleanup(chain, 0.8);
  const sampled = playSample('thud', v, t, dest);
  toneDrop(dest, t, rand(80, 105), rand(30, 42), sampled ? 0.06 + v * 0.13 : 0.18 + v * 0.38, 0.24 + v * 0.16);
  thudLayers(v, t, dest, sampled);
}

// Direction-dependent impact: timbre follows which zone took the hit.
// zone null = wall hit. Synth fallbacks reuse the crunch/thud recipes.
export function playImpactSound(intensity: number, distM: number | undefined, pan: number | undefined, zone: 'front' | 'rear' | 'side' | null): void {
  if (!AC || !save.sound) return;
  const v = clamp(intensity || 0, 0, 1);
  if (!gate('crunch', v, 55) || !voiceSlot(v, 1.0)) return;
  const t = AC.currentTime;
  const chain = spatialChain(distM, pan), dest = chain ? chain.input : masterGain!;
  scheduleCleanup(chain, 1.3);
  let cat = 'synth';
  let scraped = false;
  if (zone === 'front') {
    const sampled = playSample('crash', v, t, dest);
    toneDrop(dest, t, rand(105, 145), rand(32, 48), sampled ? 0.05 + v * 0.13 : 0.16 + v * 0.4, 0.18 + v * 0.14);
    crunchLayers(v, t, dest, sampled, 1);
    cat = sampled ? 'crash' : 'synth';
  } else if (zone === 'side') {
    const sampled = playSample('side', v, t, dest);
    toneDrop(dest, t, rand(95, 125), rand(30, 45), sampled ? 0.05 + v * 0.12 : 0.14 + v * 0.35, 0.18 + v * 0.14);
    crunchLayers(v, t, dest, sampled, 0.65);
    if (Math.random() < 0.45) scraped = playSample('scrape', v, t, dest);
    cat = sampled ? 'side' : 'synth';
  } else if (zone === 'rear') {
    let sampled = playSample('deep', v, t, dest);
    let usedCat: SampleCat = 'deep';
    if (!sampled) { sampled = playSample('thud', v, t, dest); usedCat = 'thud'; }
    toneDrop(dest, t, rand(70, 95), rand(26, 38), sampled ? 0.07 + v * 0.16 : 0.18 + v * 0.4, 0.26 + v * 0.18);
    thudLayers(v, t, dest, sampled);
    cat = sampled ? usedCat : 'synth';
  } else {
    const primary: SampleCat = v >= 0.55 ? 'deep' : 'thud';
    const sampled = playSample(primary, v, t, dest);
    toneDrop(dest, t, rand(80, 105), rand(30, 42), sampled ? 0.06 + v * 0.13 : 0.18 + v * 0.38, 0.24 + v * 0.16);
    thudLayers(v, t, dest, sampled);
    if (v >= 0.5 && Math.random() < 0.4) scraped = playSample('scrape', v, t, dest);
    cat = sampled ? primary : 'synth';
  }
  impactPlayed[cat] = (impactPlayed[cat] || 0) + 1;
  if (scraped) impactPlayed['scrape'] = (impactPlayed['scrape'] || 0) + 1;
  lastImpact = { cat, pan: pan ?? null, zone: zone ?? null };
}

// Glass break: crack + cluster + quiet ring modes + falling fragments,
// including a later, quieter wave of taps as pieces bounce and settle.
export function playGlass(intensity: number, distM?: number, pan?: number): void {
  if (!AC || !save.sound) return;
  const v = clamp(intensity || 0, 0, 1);
  if (!gate('glass', v, 300) || !voiceSlot(v, 1.0)) return;
  const t = AC.currentTime;
  const chain = spatialChain(distM, pan), dest = chain ? chain.input : masterGain!;
  scheduleCleanup(chain, 1.2);
  if (playSample('glass', v, t, dest)) return;
  noiseBurst({ type: 'highpass', freq: 2600, peak: 0.06 + v * 0.16, dur: 0.055, rate: rand(1.1, 1.4) }, t, dest);
  noiseBurst({ type: 'bandpass', freq: 6000, q: 0.9, peak: 0.04 + v * 0.13, dur: 0.28, rate: rand(1.1, 1.5) }, t, dest);
  for (const [freq, g0, d0] of [[3400, 0.028, 0.13], [5300, 0.02, 0.1], [7900, 0.014, 0.07], [11200, 0.008, 0.05]]) {
    ping(freq * rand(0.97, 1.03), v * g0, d0, 'sine', t, dest);
  }
  const taps = 8 + Math.floor(rand(0, 7));
  for (let i = 0; i < taps; i++) {
    ping(rand(2500, 9000), (0.008 + v * 0.02) * rand(0.5, 1.1), rand(0.03, 0.09), i % 3 ? 'sine' : 'triangle', t + rand(0, 0.07), dest);
  }
  for (let i = 0; i < 3; i++) {
    ping(rand(2500, 8000), (0.005 + v * 0.012) * rand(0.5, 1), rand(0.03, 0.07), 'sine', t + rand(0.3, 0.85), dest);
  }
}

export function playHorn(): void {
  if (!AC || !save.sound || !gate('horn', 1, 220)) return;
  const t = AC.currentTime;
  // One shared lowpass softens the square fundamentals.
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1500; f.connect(masterGain!);
  for (const base of [400, 500]) {
    for (const [mult, peak, type] of [[1, 0.04, 'square'], [2, 0.016, 'sine'], [3, 0.007, 'sine']] as [number, number, OscillatorType][]) {
      const o = AC.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(base * mult, t);
      o.frequency.exponentialRampToValueAtTime(base * mult * 0.94, t + 0.26);
      const g = AC.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.015);
      g.gain.setValueAtTime(peak, t + 0.17);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g); g.connect(f);
      o.start(t); o.stop(t + 0.32);
      hookEnd(o, [o, g]);
    }
  }
  setTimeout(() => { try { f.disconnect(); } catch {} }, 700);
}

export function playClick(): void {
  if (!AC || !save.sound) return;
  const t = AC.currentTime;
  ping(620, 0.04, 0.06, 'sine', t, masterGain);
  noiseBurst({ type: 'highpass', freq: 3000, peak: 0.01, dur: 0.03, rate: 1.6 }, t, masterGain);
}

export function playCheer(big: boolean = false): void {
  if (!AC || !save.sound) return;
  const t = AC.currentTime, dur = big ? 2.2 : 1.1;
  const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const layers = [[850, 0.7, big ? 0.12 : 0.05, dur], [1650, 1.1, big ? 0.055 : 0.022, dur * 0.7]];
  const gains: AudioNode[] = [];
  for (const [freq, q, peak, d] of layers) {
    const bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
    const g = AC.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.25);
    g.gain.linearRampToValueAtTime(0.001, t + d);
    src.connect(bp); bp.connect(g); g.connect(masterGain!);
    gains.push(bp, g);
  }
  src.start(t, rand(0, 1)); src.stop(t + dur + 0.1);
  hookEnd(src, [src, ...gains]);
}

export function startEngineSound(): void {
  if (!AC || engineNodes) return;
  const o1 = AC.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 52; o1.detune.value = 8;
  const o2 = AC.createOscillator(); o2.type = 'square'; o2.frequency.value = 26; o2.detune.value = -6;
  const o3 = AC.createOscillator(); o3.type = 'sine'; o3.frequency.value = 52;
  const g1 = AC.createGain(); g1.gain.value = 0.65;
  const g2 = AC.createGain(); g2.gain.value = 0.28;
  const g3 = AC.createGain(); g3.gain.value = 0.4;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.Q.value = 1.2;
  const g = AC.createGain(); g.gain.value = 0.05;
  // Exhaust rasp rides the same lowpass as the oscillators, so load opens both together.
  const raspSrc = AC.createBufferSource(); raspSrc.buffer = noiseBuf; raspSrc.loop = true;
  const raspFilter = AC.createBiquadFilter(); raspFilter.type = 'bandpass'; raspFilter.frequency.value = 800; raspFilter.Q.value = 0.8;
  const raspGain = AC.createGain(); raspGain.gain.value = 0.03;
  raspSrc.connect(raspFilter); raspFilter.connect(raspGain); raspGain.connect(f);
  // Idle lope: 9 Hz LFO summed onto gain and pitch; update fades it out with rpm.
  const lfo = AC.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 9;
  const lfoGain = AC.createGain(); lfoGain.gain.value = 0; lfo.connect(lfoGain); lfoGain.connect(g.gain);
  const lfoFreq1 = AC.createGain(); lfoFreq1.gain.value = 0; lfo.connect(lfoFreq1); lfoFreq1.connect(o1.frequency);
  const lfoFreq2 = AC.createGain(); lfoFreq2.gain.value = 0; lfo.connect(lfoFreq2); lfoFreq2.connect(o2.frequency); lfoFreq2.connect(o3.frequency);
  o1.connect(g1); g1.connect(f);
  o2.connect(g2); g2.connect(f);
  o3.connect(g3); g3.connect(f);
  f.connect(g); g.connect(masterGain!);
  o1.start(); o2.start(); o3.start(); raspSrc.start(0, rand(0, 1.5)); lfo.start();
  engineNodes = { o1, o2, o3, g, f, g1, g2, g3, raspSrc, raspFilter, raspGain, lfo, lfoGain, lfoFreq1, lfoFreq2, prevThr: 0, prevLoad: 0, lastBackfire: 0 };
}

export function updateEngineSound(level: number, throttleOn: number | boolean, load: number = 0): void {
  if (!engineNodes || !AC) return;
  if (AC.state === 'suspended') { try { AC.resume(); } catch {} }
  const t = AC.currentTime;
  const lv = clamp(level, 0, 1), ld = clamp(load, 0, 1);
  const thr = clamp(Number(throttleOn) || 0, 0, 1); // accepts boolean (keys.up) or 0-1
  const fr = 46 + lv * 175 + thr * 16;
  engineNodes.o1.frequency.setTargetAtTime(fr, t, 0.06);
  engineNodes.o2.frequency.setTargetAtTime(fr / 2, t, 0.06);
  engineNodes.o3.frequency.setTargetAtTime(fr, t, 0.06);
  engineNodes.g.gain.setTargetAtTime(0.026 + lv * 0.04 + thr * 0.012, t, 0.1);
  engineNodes.f.frequency.setTargetAtTime(700 + ld * 1800 + lv * 400, t, 0.1); // opens with load and rpm
  engineNodes.raspGain.gain.setTargetAtTime(0.025 + ld * 0.13 + lv * 0.04, t, 0.1);
  engineNodes.raspFilter.frequency.setTargetAtTime(550 + lv * 900 + ld * 300, t, 0.1);
  const lope = 1 - lv; // idle character, gone by full rpm
  engineNodes.lfoGain.gain.setTargetAtTime(engineNodes.g.gain.value * 0.08 * lope, t, 0.1);
  engineNodes.lfoFreq1.gain.setTargetAtTime(fr * 0.012 * lope, t, 0.1);
  engineNodes.lfoFreq2.gain.setTargetAtTime(fr * 0.006 * lope, t, 0.1);
  const strain = clamp((ld - 0.5) * 2, 0, 1);
  engineNodes.o2.detune.setTargetAtTime(-6 + strain * 8, t, 0.06);
  // Boost lift: throttle falls off while load was high -> exhaust crackle.
  const now = performance.now();
  if (engineNodes.prevThr > 0.7 && thr < 0.3 && engineNodes.prevLoad > 0.55 && now - engineNodes.lastBackfire >= 400) {
    engineNodes.lastBackfire = now;
    const pops = 2 + Math.floor(rand(0, 3)); // 2-4 pops
    for (let i = 0; i < pops; i++) noiseBurst({ type: 'bandpass', freq: rand(340, 460), q: 1, peak: rand(0.05, 0.11), dur: rand(0.05, 0.09), rate: rand(0.8, 1.3), delay: i * rand(0.04, 0.07) }, t, masterGain);
  }
  engineNodes.prevThr = thr; engineNodes.prevLoad = ld;
}

function fadeStop(gainNode: GainNode, stopFns: (() => void)[], seconds: number = 0.15): void {
  try { gainNode.gain.setTargetAtTime(0, AC!.currentTime, 0.03); } catch {}
  setTimeout(() => { for (const fn of stopFns) { try { fn(); } catch {} } }, seconds * 1000);
}

export function stopEngineSound(): void {
  if (!engineNodes) return;
  const n = engineNodes; engineNodes = null;
  fadeStop(n.g, [
    () => n.o1.stop(), () => n.o2.stop(), () => n.o3.stop(), () => n.raspSrc.stop(), () => n.lfo.stop(),
    () => n.g1.disconnect(), () => n.g2.disconnect(), () => n.g3.disconnect(),
    () => n.f.disconnect(), () => n.g.disconnect(), () => n.raspGain.disconnect(), () => n.raspFilter.disconnect(),
  ]);
}

export function startSkid(): void {
  if (!AC || skidNodes) return;
  const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1;
  const g = AC.createGain(); g.gain.value = 0;
  const f2 = AC.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 2400; f2.Q.value = 1.4;
  const g2 = AC.createGain(); g2.gain.value = 0;
  src.connect(f); f.connect(g); g.connect(masterGain!);
  src.connect(f2); f2.connect(g2); g2.connect(masterGain!);
  src.start(0, rand(0, 1.5));
  skidNodes = { src, f, g, f2, g2 };
}

export function updateSkid(level: number): void {
  if (!skidNodes || !AC) return;
  const lv = clamp(level, 0, 1), t = AC.currentTime;
  skidNodes.src.playbackRate.setTargetAtTime(0.9 + lv * 0.25, t, 0.05); // slight pitch rise with slip
  skidNodes.f.frequency.setTargetAtTime(750 + lv * 700, t, 0.05);
  skidNodes.f2.frequency.setTargetAtTime(2000 + lv * 1200, t, 0.05);
  skidNodes.g.gain.setTargetAtTime(lv * 0.09, t, 0.05);
  skidNodes.g2.gain.setTargetAtTime(lv * 0.03, t, 0.05);
}

export function stopSkid(): void {
  if (!skidNodes) return;
  const n = skidNodes; skidNodes = null;
  fadeStop(n.g, [() => n.g2.gain.setTargetAtTime(0, AC!.currentTime, 0.03)]);
  setTimeout(() => { try { n.src.stop(); } catch {} try { n.f.disconnect(); n.g.disconnect(); n.f2.disconnect(); n.g2.disconnect(); } catch {} }, 150);
}

export function startCrowd(): void {
  if (!AC || crowdNodes) return;
  const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
  const g = AC.createGain(); g.gain.value = 0.014;
  // Slow swell: ±40% of base around .014, never reaching silence.
  const lfo = AC.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.07;
  const lfoGain = AC.createGain(); lfoGain.gain.value = 0.014 * 0.4;
  lfo.connect(lfoGain); lfoGain.connect(g.gain);
  src.connect(f); f.connect(g); g.connect(masterGain!);
  src.start(0, rand(0, 1.5)); lfo.start();
  crowdNodes = { src, g, lfo };
}

export function stopCrowd(): void {
  if (!crowdNodes) return;
  const n = crowdNodes; crowdNodes = null;
  fadeStop(n.g, [
    () => n.src.stop(), () => n.lfo.stop(),
    () => n.g.disconnect(),
  ]);
}
