/**
 * Demo entry point: wires the avatar driver, the mock Greta behavior source,
 * the realizer, and the inspector panel, and handles the demo UI.
 */
import './style.css';
import { TalkingHeadDriver } from './avatar/talkinghead-driver';
import { Realizer } from './bridge/realizer';
import { FapStreamPlayer } from './bridge/fap-stream-player';
import { MockGretaSource, SAMPLES } from './behavior-source/mock-greta';
import { FAP_SAMPLES } from './behavior-source/mock-fap';
import { GretaWebSocketAdapter } from './behavior-source/greta-adapter';
import type { FapFrame } from './bridge/fap-frame';
import { GRETA_WS_URL, GRETA_BML_TOPIC, GRETA_FAP_TOPIC } from './config';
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
  // Second realization path: Greta's MPEG-4 FAP frame stream -> per-frame face.
  const fapPlayer = new FapStreamPlayer(driver, {
    onFrame: (s) => inspector.showFrame(s),
    onStatus: setStatus,
  });
  const source = new MockGretaSource();

  // The realizer/FAP player drive the same avatar. The realizer plays BML
  // (canned buttons / paste box / live Greta); the FAP player plays a low-level
  // FAP frame stream (canned button / live Greta). A `busy` guard serializes
  // them so the two never fight over the avatar at once.
  let busy = false;
  const runExclusive = (work: () => Promise<void>): void => {
    if (busy) return;
    busy = true;
    setControlsEnabled(false);
    work()
      .then(() => setStatus('idle'))
      .catch((err) => setStatus(`error: ${err?.message ?? err}`))
      .finally(() => {
        busy = false;
        setControlsEnabled(true);
      });
  };
  const drive = (bml: string): void => runExclusive(() => realizer.play(bml));
  const fapDrive = (frames: FapFrame[], fps: number): void =>
    runExclusive(() => fapPlayer.play(frames, { fps, isSpeaking: () => false }));
  source.onBml(drive);

  function setControlsEnabled(enabled: boolean): void {
    samplesEl.querySelectorAll('button').forEach((b) => (b.disabled = !enabled));
    playBtn.disabled = !enabled;
  }

  // Build sample buttons from the canned BML set.
  for (const sample of SAMPLES) {
    const btn = document.createElement('button');
    btn.className = 'sample-btn';
    btn.textContent = sample.label;
    btn.title = sample.description;
    btn.addEventListener('click', () => source.emit(sample.id));
    samplesEl.appendChild(btn);
  }

  // Build sample buttons for the canned FAP frame streams (the second path).
  for (const sample of FAP_SAMPLES) {
    const btn = document.createElement('button');
    btn.className = 'sample-btn fap-btn';
    btn.textContent = sample.label;
    btn.title = sample.description;
    btn.addEventListener('click', () => fapDrive(sample.frames, sample.fps));
    samplesEl.appendChild(btn);
  }

  playBtn.addEventListener('click', () => {
    const bml = bmlInput.value.trim();
    if (bml) source.emitRaw(bml);
  });
  stopBtn.addEventListener('click', () => {
    realizer.stop();
    fapPlayer.stop();
  });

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

  // Optionally connect a real Greta engine. With no VITE_GRETA_WS_URL the demo
  // runs entirely on the mock above; when set, live BML drives the same realizer
  // (the canned buttons keep working as a fallback). If the connection fails we
  // log it and stay on the mock so the demo remains usable.
  if (GRETA_WS_URL) {
    const live = new GretaWebSocketAdapter({
      url: GRETA_WS_URL,
      topic: GRETA_BML_TOPIC,
      fapTopic: GRETA_FAP_TOPIC,
      onStatus: (m) => setStatus(`Greta: ${m}`),
    });
    live.onBml(drive);
    live.onFap((frames) => fapDrive(frames, 25)); // Greta's default FAP frame rate
    try {
      await live.connect();
    } catch (err) {
      console.error('Greta connection failed; using mock source.', err);
      setStatus(`Greta unavailable (${(err as Error)?.message ?? err}) — using mock`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  const statusEl = document.getElementById('status');
  if (statusEl) statusEl.textContent = `error: ${err?.message ?? err}`;
});
