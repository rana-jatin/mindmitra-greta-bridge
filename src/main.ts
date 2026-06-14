/**
 * Demo entry point: wires the avatar driver, the mock Greta behavior source,
 * the realizer, and the inspector panel, and handles the demo UI.
 */
import './style.css';
import { TalkingHeadDriver } from './avatar/talkinghead-driver';
import { Realizer } from './bridge/realizer';
import { MockGretaSource, SAMPLES } from './behavior-source/mock-greta';
import { Inspector } from './ui/inspector';

function need<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

async function main(): Promise<void> {
  const avatarEl = need('avatar');
  const statusEl = need('status');
  const samplesEl = need('samples');
  const bmlInput = need<HTMLTextAreaElement>('bml-input');
  const playBtn = need<HTMLButtonElement>('play-btn');
  const stopBtn = need<HTMLButtonElement>('stop-btn');
  const inspector = new Inspector(need('timeline'), need('live'));

  const setStatus = (msg: string) => {
    statusEl.textContent = msg;
  };

  const driver = new TalkingHeadDriver();
  const realizer = new Realizer(driver, {
    onTimeline: (tl) => inspector.showTimeline(tl),
    onFrame: (s) => inspector.showFrame(s),
    onStatus: setStatus,
  });
  const source = new MockGretaSource();

  // The realizer is the behavior-source's handler: BML in -> avatar out.
  let busy = false;
  source.onBml((bml) => {
    if (busy) return;
    busy = true;
    setControlsEnabled(false);
    realizer
      .play(bml)
      .then(() => setStatus('idle'))
      .catch((err) => setStatus(`error: ${err?.message ?? err}`))
      .finally(() => {
        busy = false;
        setControlsEnabled(true);
      });
  });

  function setControlsEnabled(enabled: boolean): void {
    samplesEl.querySelectorAll('button').forEach((b) => (b.disabled = !enabled));
    playBtn.disabled = !enabled;
  }

  // Build sample buttons from the canned set.
  for (const sample of SAMPLES) {
    const btn = document.createElement('button');
    btn.className = 'sample-btn';
    btn.textContent = sample.label;
    btn.title = sample.description;
    btn.addEventListener('click', () => source.emit(sample.id));
    samplesEl.appendChild(btn);
  }

  playBtn.addEventListener('click', () => {
    const bml = bmlInput.value.trim();
    if (bml) source.emitRaw(bml);
  });
  stopBtn.addEventListener('click', () => realizer.stop());

  // Seed the paste box with the empathic-listen sample for discoverability.
  bmlInput.value = SAMPLES.find((s) => s.id === 'empathic-listen')?.bml.trim() ?? '';

  // Load the avatar.
  setControlsEnabled(false);
  setStatus('loading avatar…');
  await driver.init(avatarEl, (loaded, total) =>
    setStatus(`loading avatar… ${total ? Math.round((loaded / total) * 100) : 0}%`),
  );
  driver.gaze('user', 60000); // resting eye contact until a sequence plays
  setStatus('ready — pick a behavior');
  setControlsEnabled(true);
}

main().catch((err) => {
  console.error(err);
  const statusEl = document.getElementById('status');
  if (statusEl) statusEl.textContent = `error: ${err?.message ?? err}`;
});
