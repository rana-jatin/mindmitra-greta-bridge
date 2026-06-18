/**
 * FAP stream player: a decoded MPEG-4 FAP frame stream -> per-frame avatar drive.
 *
 * This is the second realization path, parallel to `Realizer`. Where the
 * realizer plays discrete, timed BML behaviors through attack/sustain/release
 * envelopes, this plays a *continuous* FAP frame track: each frame is already a
 * fully-formed facial pose computed by Greta, so there is no envelope to apply —
 * we just map each frame to ARKit and commit it at its own time.
 *
 *   parse (fap-frame.ts) -> fapFrameToArkit (fap-to-arkit.ts) -> commitFrame
 *
 * Source frames (~25 fps from Greta) are sparser than the render loop, so the
 * player holds the most recent frame between updates. It reuses the disentangled
 * mouth rule from the realizer: while speech is playing, TalkingHead's lip-sync
 * owns the lower face, so those morphs are stripped to avoid fighting visemes.
 *
 * Arbitration: when a FAP stream is active it owns the blendshapes; BML
 * <head>/<gaze>/<speech> keep flowing through the realizer. Full BML+FAP face
 * co-arbitration (layering a FAP stream under BML face behaviors) is a follow-up.
 */

import { LOWER_FACE_BLENDSHAPES, type ArkitMap } from './arkit';
import { fapFrameToArkit } from './fap-to-arkit';
import { DEFAULT_FAPU, type FapuTable } from './fap-arkit-map';
import type { FapFrame } from './fap-frame';
import type { FrameSnapshot } from './realizer';
import type { TalkingHeadDriver } from '../avatar/talkinghead-driver';

export interface FapStreamCallbacks {
  onFrame?: (snapshot: FrameSnapshot) => void;
  onStatus?: (message: string) => void;
}

export interface FapPlayOptions {
  /** Frames per second the stream was authored at (frame index -> time). */
  fps?: number;
  /** FAPU calibration for normalization (defaults to {@link DEFAULT_FAPU}). */
  fapu?: FapuTable;
  /** Predicate: is speech playing? If so, lower-face morphs are stripped. */
  isSpeaking?: () => boolean;
}

/** Default Greta FAP frame rate. */
const DEFAULT_FPS = 25;
/** Tail (ms) after the last frame, to let the pose settle before stop. */
const TAIL_MS = 400;
/** Inspector emit throttle. */
const FRAME_EMIT_INTERVAL_MS = 80;

interface BakedFrame {
  timeMs: number;
  pose: ArkitMap;
  id: string;
}

export class FapStreamPlayer {
  private stopped = false;
  private resolvePlay: (() => void) | null = null;
  private lastEmit = 0;

  constructor(
    private driver: TalkingHeadDriver,
    private cb: FapStreamCallbacks = {},
  ) {}

  /** Play a decoded FAP frame stream. Resolves when the stream ends. */
  async play(frames: FapFrame[], opts: FapPlayOptions = {}): Promise<void> {
    this.stop(); // cancel anything in flight
    this.stopped = false;
    if (frames.length === 0) return;

    const fps = opts.fps && opts.fps > 0 ? opts.fps : DEFAULT_FPS;
    const fapu = opts.fapu ?? DEFAULT_FAPU;
    const isSpeaking = opts.isSpeaking ?? (() => false);

    // Pre-bake each frame to an ARKit pose + timestamp, sorted by frame index.
    const baked: BakedFrame[] = [...frames]
      .sort((a, b) => a.frameNumber - b.frameNumber)
      .map((f) => ({
        timeMs: (f.frameNumber * 1000) / fps,
        pose: fapFrameToArkit(f, fapu),
        id: `fap#${f.frameNumber}`,
      }));
    const lastTime = baked[baked.length - 1].timeMs;

    this.cb.onStatus?.('playing FAP stream…');

    return new Promise<void>((resolve) => {
      this.resolvePlay = resolve;
      const start = performance.now();
      this.lastEmit = 0;
      let idx = 0;

      this.driver.setFrameCallback(() => {
        if (this.stopped) return;
        const elapsed = performance.now() - start;

        // Advance to the latest frame whose time has passed; hold it until the
        // next one is due (source frames are sparser than the render loop).
        while (idx + 1 < baked.length && baked[idx + 1].timeMs <= elapsed) idx++;
        const cur = baked[idx];

        const speaking = isSpeaking();
        const acc: Record<string, number> = {};
        for (const name of Object.keys(cur.pose) as (keyof ArkitMap)[]) {
          if (speaking && LOWER_FACE_BLENDSHAPES.has(name)) continue; // visemes own the mouth
          acc[name] = cur.pose[name]!;
        }

        this.driver.commitFrame(acc);
        this.emitFrame(elapsed, speaking, cur.id, acc);

        if (elapsed > lastTime + TAIL_MS) this.finish();
      });
    });
  }

  /** Stop the current stream and release the face. */
  stop(): void {
    this.stopped = true;
    this.driver.setFrameCallback(null);
    this.driver.clearAll();
    if (this.resolvePlay) {
      const r = this.resolvePlay;
      this.resolvePlay = null;
      r();
    }
  }

  private finish(): void {
    if (this.stopped) return;
    this.stop();
  }

  private emitFrame(
    elapsedMs: number,
    speaking: boolean,
    activeId: string,
    acc: Record<string, number>,
  ): void {
    if (!this.cb.onFrame) return;
    const now = performance.now();
    if (now - this.lastEmit < FRAME_EMIT_INTERVAL_MS) return;
    this.lastEmit = now;
    const deltas: Record<string, number> = {};
    for (const k of Object.keys(acc)) deltas[k] = Math.round(acc[k] * 1000) / 1000;
    this.cb.onFrame({
      elapsedMs: Math.round(elapsedMs),
      speaking,
      activeIds: [activeId],
      deltas,
    });
  }
}
