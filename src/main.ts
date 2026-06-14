/**
 * SPIKE (temporary): validate the TalkingHead driver end-to-end — load the
 * avatar and drive a smile + gentle nod through the realtime morph channel.
 * Replaced by the full demo UI in a later step.
 */
import './style.css';
import { TalkingHeadDriver } from './avatar/talkinghead-driver';
import { faceUnitsToArkit } from './bridge/fap-to-arkit';
import { HEAD_MOTION } from './config';

async function main(): Promise<void> {
  const container = document.getElementById('avatar');
  if (!container) throw new Error('missing #avatar');

  const driver = new TalkingHeadDriver();
  const status = document.getElementById('status');
  if (status) status.textContent = 'loading avatar…';

  await driver.init(container, (loaded, total) => {
    if (status) status.textContent = `loading avatar… ${total ? Math.round((loaded / total) * 100) : 0}%`;
  });

  if (status) status.textContent = 'avatar ready — smiling + nodding';
  driver.gaze('user', 60000);

  // A soft genuine smile (AU6 cheek raise + AU12 lip corners).
  const smile = faceUnitsToArkit('facs', [
    { code: 6, amount: 0.5 },
    { code: 12, amount: 0.7 },
  ]);

  const start = performance.now();
  driver.setFrameCallback(() => {
    const t = (performance.now() - start) / 1000;
    // Gentle periodic nod on top of the sustained smile.
    const pitch = HEAD_MOTION.nodMaxRad * 0.5 * (0.5 - 0.5 * Math.cos(t * 1.6));
    driver.commitFrame({ ...smile, headRotateX: pitch });
  });
}

main().catch((err) => {
  console.error(err);
  const status = document.getElementById('status');
  if (status) status.textContent = `error: ${err?.message ?? err}`;
});
