// gameAdapter first: its module body installs the THREE loading-manager
// callbacks loadsPending() relies on, before importing ../main starts the
// arena/crowd GLB loads.
import * as adapterModule from './gameAdapter';
import '../main';
import { setExternalDriverHook } from '../main';
import { OBS_SPEC_VERSION } from './vectorSpec';
import { createObsCapture } from './obsCapture';
import { registerTrainingApi } from './api/trainingApi';
import { cloneDefaultManifest, parseManifest } from './api/manifest';
import type { AgentManifest } from './api/manifest';
import { ScriptDriver } from './drivers/scriptDriver';
import { OnnxDriver } from './drivers/onnxDriver';
import { AgentPlayer } from './agentPlayer';
import { mountAgentPanel } from './panel';
import type { AgentPanel } from './panel';

// Agent page entry: boot the game (../main), then wire the agent layer onto
// the debug surface main.ts attached for this page.

const scriptDriver = new ScriptDriver();
const onnxDriver = new OnnxDriver();
let panel: AgentPanel | null = null;
let agentPlayer: AgentPlayer | null = null;

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function loadModelFile(modelFile: File, manifestFile: File | null): Promise<void> {
  try {
    let manifest: AgentManifest = cloneDefaultManifest();
    if (manifestFile) {
      const parsed: unknown = JSON.parse(await manifestFile.text());
      manifest = parseManifest(parsed);
    }
    if (manifest.specVersion !== OBS_SPEC_VERSION) {
      // Drop any previously loaded model so it cannot keep driving under a
      // manifest that was just refused.
      await onnxDriver.unload();
      panel?.setStatus(
        `Spec version mismatch: manifest ${manifest.specVersion} vs page ${OBS_SPEC_VERSION}. Model not loaded.`,
      );
      return;
    }
    const buf = await modelFile.arrayBuffer();
    await onnxDriver.load(buf, manifest);
    agentPlayer?.setFrameSize(manifest.image.width, manifest.image.height);
    panel?.setStatus(`Model loaded: ${modelFile.name}.`);
  } catch (e) {
    panel?.setStatus(`Model load failed: ${errorText(e)}`);
  }
}

function applyDriverToSeat(carId: number, kind: string, isPlayerSeat: boolean): boolean {
  if (!agentPlayer) return false;
  if (kind === 'script') {
    // Fresh instance per opponent seat (own stuck counter); the player seat
    // reuses the shared scriptDriver exposed for tests.
    const driver = isPlayerSeat ? scriptDriver : new ScriptDriver();
    if (isPlayerSeat) scriptDriver.reset();
    agentPlayer.setSeatDriver(carId, driver);
    return true;
  }
  if (kind === 'onnx') {
    if (!onnxDriver.isLoaded()) {
      panel?.setStatus('Load an ONNX model first.');
      return false;
    }
    // One shared OnnxDriver: decide() is pure per observation and the seat
    // manager awaits calls serially, so sharing one session is safe.
    agentPlayer.setSeatDriver(carId, onnxDriver);
    return true;
  }
  agentPlayer.setSeatDriver(carId, null);
  return true;
}

function assignOpponents(kind: string): boolean {
  if (!agentPlayer) return false;
  if (kind === 'onnx' && !onnxDriver.isLoaded()) {
    panel?.setStatus('Load an ONNX model first.');
    return false;
  }
  for (const c of adapterModule.getCarStates()) {
    if (c.isPlayer) continue;
    applyDriverToSeat(c.id, kind, false);
  }
  return true;
}

function clearOpponentSeats(): void {
  if (!agentPlayer) return;
  for (const c of adapterModule.getCarStates()) {
    if (!c.isPlayer) agentPlayer.setSeatDriver(c.id, null);
  }
}

function handleStart(): void {
  if (!agentPlayer || !panel) return;
  const m = adapterModule.mode();
  if (m !== 'racing' && m !== 'countdown') {
    panel.setStatus('Start a derby first (garage Start button), then Start.');
    return;
  }
  const pid = adapterModule.playerId();
  if (pid === null) {
    panel.setStatus('No player car yet; start a derby first.');
    return;
  }
  const kind = panel.getPlayerDriver();
  // Live play restores sound (training episodes run muted, spec section 5).
  adapterModule.setLiveSound();
  if (!applyDriverToSeat(pid, kind, true)) return;
  const oppKind = panel.getOpponentDriver();
  const oppOn = panel.opponentsEnabled();
  // Opponents use their own picker, independent of the player seat (e.g.
  // Human player + ONNX opponents). 'ai' simply leaves the built-in AI.
  const oppOk = !oppOn || assignOpponents(oppKind);
  if (!oppOn) clearOpponentSeats();
  if (!oppOk) return; // e.g. ONNX opponents with no model loaded: stay stopped, status explains why
  agentPlayer.start();
  panel.setRunning(true);
  if (oppOk) {
    const who = kind === 'human' ? 'You drive (human)' : `Agent driving (${kind})`;
    panel.setStatus(oppOn ? `${who}; opponents: ${oppKind}.` : `${who}.`);
  }
}

function handleStop(): void {
  agentPlayer?.stop();
  panel?.setRunning(false);
  panel?.setOverridden(false);
  panel?.setStatus('Agent stopped.');
}

function handleResume(): void {
  agentPlayer?.resumePlayer();
  panel?.setOverridden(false);
  panel?.setStatus('Agent resumed.');
}

function handlePlayerDriverChange(kind: string): void {
  if (!agentPlayer || !agentPlayer.isRunning() || !panel) return;
  const pid = adapterModule.playerId();
  if (pid === null) return;
  if (applyDriverToSeat(pid, kind, true)) {
    panel.setOverridden(false);
    panel.setStatus(`Player driver: ${kind}.`);
  }
}

function handleOpponentDriverChange(kind: string): void {
  if (!agentPlayer || !agentPlayer.isRunning() || !panel || !panel.opponentsEnabled()) return;
  if (assignOpponents(kind)) panel.setStatus(`Opponent drivers: ${kind}.`);
  else clearOpponentSeats(); // refused (no model): don't leave the old driver latched
}

function handleOpponentsToggle(enabled: boolean): void {
  if (!agentPlayer || !agentPlayer.isRunning() || !panel) return;
  if (enabled) {
    const kind = panel.getOpponentDriver();
    if (assignOpponents(kind)) panel.setStatus(`Opponent drivers: ${kind}.`);
  } else clearOpponentSeats();
}

panel = mountAgentPanel({
  onLoadModel: (modelFile, manifestFile) => { void loadModelFile(modelFile, manifestFile); },
  onStart: handleStart,
  onStop: handleStop,
  onResume: handleResume,
  onPlayerDriverChange: handlePlayerDriverChange,
  onOpponentDriverChange: handleOpponentDriverChange,
  onOpponentsToggle: handleOpponentsToggle,
});

const dbg = window.__steelMoney;
if (!dbg || !dbg.renderer) {
  panel.setStatus('Agent unavailable: game debug surface missing.');
} else {
  const capture = createObsCapture({ renderer: dbg.renderer, adapter: adapterModule });
  agentPlayer = new AgentPlayer({ adapter: adapterModule, capture });
  agentPlayer.onHumanOverride = () => {
    panel?.setOverridden(true);
    panel?.setStatus('Human override: player seat paused. Press Resume agent to hand control back.');
  };
  agentPlayer.onDriverError = (carId, message) => {
    panel?.setInference(0);
    panel?.setStatus(`Driver error (car ${carId}): ${message} Seat cleared — fix the model/manifest and press Start.`);
  };
  agentPlayer.onStaleSeats = () => {
    panel?.setRunning(false);
    panel?.setOverridden(false);
    panel?.setStatus('Race restarted with new cars — agent stopped. Press Start to re-seat drivers.');
  };

  const record = dbg as unknown as Record<string, unknown>;
  registerTrainingApi(record, { adapter: adapterModule, capture });
  record.agentTest = { adapter: adapterModule, capture, scriptDriver, onnxDriver, agentPlayer, loadsPending: adapterModule.loadsPending };

  setExternalDriverHook((car) => (agentPlayer ? agentPlayer.hookFn(car) : null));

  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f && f.name.toLowerCase().endsWith('.onnx')) void loadModelFile(f, null);
  });

  panel.setStatus('Ready. Start a derby, pick a driver, then Start. Drag an .onnx file onto the page to load it.');

  window.setInterval(() => {
    if (agentPlayer?.isRunning() && onnxDriver.isLoaded() && (panel?.getPlayerDriver() === 'onnx' || (panel?.opponentsEnabled() && panel?.getOpponentDriver() === 'onnx'))) {
      panel.setInference(onnxDriver.lastInferenceMs);
    }
  }, 1000);
}
