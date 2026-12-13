// Standalone overlay for the agent page (spec section 8). Own DOM and inline
// styles only; no game markup or CSS is touched.

export interface AgentPanelHandlers {
  onLoadModel(modelFile: File, manifestFile: File | null): void;
  onStart(): void;
  onStop(): void;
  onResume(): void;
  onPlayerDriverChange(driverKind: string): void;
  onOpponentDriverChange(driverKind: string): void;
  onOpponentsToggle(enabled: boolean): void;
}

export interface AgentPanel {
  setStatus(text: string): void;
  setInference(ms: number): void;
  setOverridden(overridden: boolean): void;
  setRunning(running: boolean): void;
  getPlayerDriver(): string;
  getOpponentDriver(): string;
  opponentsEnabled(): boolean;
}

const PANEL_CSS = [
  'position:fixed;top:14px;right:14px;z-index:30;width:248px;padding:10px 12px;',
  'background:#111315;border:1px solid #2b2e33;border-left:3px solid #e8641b;',
  'color:#e8e6df;font-family:Inter,system-ui,sans-serif;font-size:12px;',
].join('');

const BTN_CSS = [
  'background:#17191c;border:1px solid #2b2e33;border-radius:0;color:#e8e6df;',
  'padding:6px 10px;cursor:pointer;font-size:12px;font-family:inherit;',
].join('');

const ACCENT_BTN_CSS = BTN_CSS + 'background:#e8641b;border-color:#e8641b;color:#fff;font-weight:700;';

export function mountAgentPanel(handlers: AgentPanelHandlers): AgentPanel {
  const root = document.createElement('div');
  root.style.cssText = PANEL_CSS;

  const title = document.createElement('div');
  title.textContent = 'Agents';
  title.style.cssText = 'font-family:Oswald,sans-serif;font-weight:600;font-size:13px;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:8px;';
  root.appendChild(title);

  const label = (text: string): HTMLLabelElement => {
    const el = document.createElement('label');
    el.textContent = text;
    el.style.cssText = 'display:block;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:#9aa0a3;font-weight:700;margin:8px 0 4px;';
    return el;
  };

  const makeSelect = (options: ReadonlyArray<readonly [string, string]>): HTMLSelectElement => {
    const el = document.createElement('select');
    el.style.cssText = 'width:100%;background:#17191c;border:1px solid #2b2e33;border-radius:0;color:#e8e6df;padding:6px;font-size:12px;';
    for (const [value, text] of options) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = text;
      el.appendChild(opt);
    }
    return el;
  };

  const select = makeSelect([['human', 'Human'], ['script', 'Script'], ['onnx', 'ONNX model']]);
  root.appendChild(label('Player driver'));
  root.appendChild(select);

  // Opponent seats have their own driver choice, independent of the player
  // seat: e.g. Human (you) + ONNX opponents in the same race.
  const oppSelect = makeSelect([['ai', 'Built-in AI'], ['script', 'Script'], ['onnx', 'ONNX model']]);
  root.appendChild(label('Opponent drivers'));
  root.appendChild(oppSelect);

  const modelInput = document.createElement('input');
  modelInput.type = 'file';
  modelInput.accept = '.onnx';
  modelInput.style.cssText = 'width:100%;font-size:11px;color:#9aa0a3;';
  root.appendChild(label('ONNX model'));
  root.appendChild(modelInput);

  const manifestInput = document.createElement('input');
  manifestInput.type = 'file';
  manifestInput.accept = '.json,application/json';
  manifestInput.style.cssText = 'width:100%;font-size:11px;color:#9aa0a3;';
  root.appendChild(label('Manifest (.json, optional)'));
  root.appendChild(manifestInput);

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;margin-top:10px;';
  const loadBtn = document.createElement('button');
  loadBtn.type = 'button';
  loadBtn.textContent = 'Load model';
  loadBtn.style.cssText = BTN_CSS;
  const startBtn = document.createElement('button');
  startBtn.type = 'button';
  startBtn.textContent = 'Start';
  startBtn.style.cssText = ACCENT_BTN_CSS;
  row.append(loadBtn, startBtn);
  root.appendChild(row);

  const resumeBtn = document.createElement('button');
  resumeBtn.type = 'button';
  resumeBtn.textContent = 'Resume agent';
  resumeBtn.style.cssText = BTN_CSS + 'width:100%;margin-top:6px;display:none;';
  root.appendChild(resumeBtn);

  const oppLabel = document.createElement('label');
  oppLabel.style.cssText = 'display:flex;gap:6px;align-items:center;margin-top:10px;font-size:12px;color:#e8e6df;cursor:pointer;';
  const oppCheck = document.createElement('input');
  oppCheck.type = 'checkbox';
  const oppText = document.createElement('span');
  oppText.textContent = 'Agents also drive opponents';
  oppLabel.append(oppCheck, oppText);
  root.appendChild(oppLabel);

  const status = document.createElement('div');
  status.style.cssText = 'margin-top:8px;font-size:11px;line-height:1.4;color:#9aa0a3;min-height:28px;';
  status.textContent = 'Idle.';
  root.appendChild(status);

  // Dedicated last-inference readout: the status poll updates this element
  // only, never clobbering the status line above.
  const inference = document.createElement('div');
  inference.style.cssText = 'font-size:11px;line-height:1.4;color:#9aa0a3;min-height:14px;';
  inference.textContent = '';
  root.appendChild(inference);

  document.body.appendChild(root);

  let running = false;
  startBtn.addEventListener('click', () => {
    if (running) handlers.onStop();
    else handlers.onStart();
  });
  loadBtn.addEventListener('click', () => {
    const f = modelInput.files && modelInput.files[0];
    if (!f) {
      status.textContent = 'Choose a .onnx model first.';
      return;
    }
    const mf = manifestInput.files && manifestInput.files[0] ? manifestInput.files[0] : null;
    handlers.onLoadModel(f, mf);
  });
  resumeBtn.addEventListener('click', () => handlers.onResume());
  select.addEventListener('change', () => handlers.onPlayerDriverChange(select.value));
  oppSelect.addEventListener('change', () => handlers.onOpponentDriverChange(oppSelect.value));
  oppCheck.addEventListener('change', () => handlers.onOpponentsToggle(oppCheck.checked));

  return {
    setStatus(text: string): void {
      status.textContent = text;
    },
    setInference(ms: number): void {
      inference.textContent = `Last inference: ${ms.toFixed(1)} ms.`;
    },
    setOverridden(overridden: boolean): void {
      resumeBtn.style.display = overridden ? 'block' : 'none';
    },
    setRunning(next: boolean): void {
      running = next;
      startBtn.textContent = next ? 'Stop' : 'Start';
    },
    getPlayerDriver(): string {
      return select.value;
    },
    getOpponentDriver(): string {
      return oppSelect.value;
    },
    opponentsEnabled(): boolean {
      return oppCheck.checked;
    },
  };
}
