/**
 * Realizer: resolved BML timeline -> per-frame avatar drive.
 *
 * play(xml) does the whole turn:
 *   1. parse BML
 *   2. pre-synthesize any <speech> (await TTS) so the scheduler knows real
 *      durations; fall back to a silent, phoneme-accurate clip with no key
 *   3. schedule sync points -> absolute ms
 *   4. run a clock: each frame, envelope every active <face> into an ARKit pose,
 *      oscillate <head> into headRotate morphs, fire <gaze>/<speech> once at
 *      their start, and commit one combined pose to the driver
 *
 * Disentangled model (from MindMitra): while speech plays, TalkingHead's
 * lip-sync owns the mouth, so the realizer strips lower-face morphs from the
 * expression pose to avoid fighting the visemes.
 */

import { clamp01, isArkitBlendshape, LOWER_FACE_BLENDSHAPES, type ArkitMap } from './arkit';
import { parseBml } from './bml-parser';
import { scheduleBml, type ResolvedTimeline } from './bml-scheduler';
import { faceUnitsToArkit } from './fap-to-arkit';
import type { FaceBehavior, GazeBehavior, HeadBehavior, SpeechBehavior, SyncPoint } from './types';
import { HEAD_MOTION } from '../config';
import { synthesizeSpeech } from '../services/tts-client';
import type { SpeechClip, TalkingHeadDriver } from '../avatar/talkinghead-driver';

export interface FrameSnapshot {
  elapsedMs: number;
  speaking: boolean;
  activeIds: string[];
  /** Rounded blendshape/headRotate values applied this frame. */
  deltas: Record<string, number>;
}

export interface RealizerCallbacks {
  onTimeline?: (timeline: ResolvedTimeline) => void;
  onFrame?: (snapshot: FrameSnapshot) => void;
  onStatus?: (message: string) => void;
}

/** Tail (ms) after the last behavior end, to let releases settle before stop. */
const TAIL_MS = 600;
/** Inspector emit throttle. */
const FRAME_EMIT_INTERVAL_MS = 80;

type ResolvedSync = Record<SyncPoint, number>;

/** Attack/sustain/release envelope in [0,1] for a face behavior. */
function envelope(elapsed: number, s: ResolvedSync): number {
  if (elapsed <= s.start || elapsed >= s.end) return 0;
  const attackEnd = Math.max(s.start, s.ready);
  const releaseStart = Math.min(s.end, s.relax);
  if (elapsed < attackEnd) {
    return attackEnd > s.start ? (elapsed - s.start) / (attackEnd - s.start) : 1;
  }
  if (elapsed <= releaseStart) return 1;
  return releaseStart < s.end ? 1 - (elapsed - releaseStart) / (s.end - releaseStart) : 1;
}

/** Head-rotation value (radians) for a nod/shake/tilt at the given time. */
function headValue(beh: HeadBehavior, s: ResolvedSync, elapsed: number): { axis: string; value: number } | null {
  const dur = s.end - s.start;
  if (dur <= 0) return null;
  const p = (elapsed - s.start) / dur;
  if (p < 0 || p > 1) return null;

  const window = Math.sin(Math.PI * p); // 0 at the ends, 1 mid -> smooth in/out
  if (beh.motion === 'tilt') {
    // A tilt is a single sustained lean, not an oscillation.
    return { axis: 'headRotateZ', value: beh.amount * HEAD_MOTION.tiltMaxRad * window };
  }
  const cycles = Math.max(1, beh.repeats);
  const osc = Math.sin(p * cycles * Math.PI * 2);
  if (beh.motion === 'nod') {
    return { axis: 'headRotateX', value: beh.amount * HEAD_MOTION.nodMaxRad * window * osc };
  }
  return { axis: 'headRotateY', value: beh.amount * HEAD_MOTION.shakeMaxRad * window * osc };
}

interface PreparedSpeech {
  clip: SpeechClip | null;
  /** Real (TTS) duration if known, else undefined -> scheduler estimates. */
  durationMs?: number;
}

export class Realizer {
  private stopped = false;
  private resolvePlay: (() => void) | null = null;
  private lastEmit = 0;

  constructor(
    private driver: TalkingHeadDriver,
    private cb: RealizerCallbacks = {},
  ) {}

  /** Parse, schedule, and play a BML string. Resolves when the sequence ends. */
  async play(xml: string): Promise<void> {
    this.stop(); // cancel anything in flight
    this.stopped = false;

    const block = parseBml(xml);

    // 1. Pre-synthesize speech so the scheduler can use real durations.
    const speeches = block.behaviors.filter((b): b is SpeechBehavior => b.kind === 'speech');
    const prepared = new Map<string, PreparedSpeech>();
    const speechDurations: Record<string, number> = {};
    for (const sp of speeches) {
      this.cb.onStatus?.(`synthesizing "${sp.text.slice(0, 40)}"…`);
      const res = await synthesizeSpeech(sp.text);
      if (res) {
        const audio = await this.driver.decodeAudio(res.audio);
        if (audio) {
          prepared.set(sp.id, {
            clip: { audio, words: res.words, wtimes: res.wtimes, wdurations: res.wdurations },
            durationMs: res.durationMs,
          });
          speechDurations[sp.id] = res.durationMs;
          continue;
        }
      }
      prepared.set(sp.id, { clip: null }); // silent fallback, duration set after scheduling
    }

    // 2. Schedule.
    const timeline = scheduleBml(block, { speechDurations });

    // 3. Build silent clips now that scheduled speech durations are known.
    for (const sp of speeches) {
      const p = prepared.get(sp.id)!;
      if (p.clip) continue;
      const rb = timeline.behaviors.find((b) => b.id === sp.id)!;
      p.clip = this.driver.buildSilentClip(sp.text, rb.endMs - rb.startMs);
    }

    this.cb.onTimeline?.(timeline);
    this.cb.onStatus?.('playing…');

    // 4. Pre-bake face poses (full-intensity ARKit map per face behavior).
    const facePoses = new Map<string, ArkitMap>();
    for (const rb of timeline.behaviors) {
      if (rb.kind === 'face') {
        const f = rb.behavior as FaceBehavior;
        facePoses.set(rb.id, faceUnitsToArkit(f.scheme, f.units));
      }
    }

    const firedGaze = new Set<string>();
    const firedSpeech = new Set<string>();

    return new Promise<void>((resolve) => {
      this.resolvePlay = resolve;
      const start = performance.now();
      this.lastEmit = 0;

      this.driver.setFrameCallback(() => {
        if (this.stopped) return;
        const elapsed = performance.now() - start;

        // Determine speaking state (any speech window active).
        let speaking = false;
        for (const rb of timeline.behaviors) {
          if (rb.kind === 'speech' && elapsed >= rb.startMs && elapsed <= rb.endMs) speaking = true;
        }

        // Accumulate the combined pose.
        const acc: Record<string, number> = {};
        const activeIds: string[] = [];
        const add = (name: string, v: number) => {
          acc[name] = (acc[name] ?? 0) + v;
        };

        for (const rb of timeline.behaviors) {
          if (rb.kind === 'face') {
            const env = envelope(elapsed, rb.sync);
            if (env <= 0) continue;
            activeIds.push(rb.id);
            const pose = facePoses.get(rb.id)!;
            for (const name of Object.keys(pose) as (keyof ArkitMap)[]) {
              if (speaking && LOWER_FACE_BLENDSHAPES.has(name)) continue; // visemes own the mouth
              add(name, (pose[name] ?? 0) * env);
            }
          } else if (rb.kind === 'head') {
            const hv = headValue(rb.behavior as HeadBehavior, rb.sync, elapsed);
            if (hv) {
              activeIds.push(rb.id);
              add(hv.axis, hv.value);
            }
          } else if (rb.kind === 'gaze') {
            if (!firedGaze.has(rb.id) && elapsed >= rb.startMs) {
              firedGaze.add(rb.id);
              this.driver.gaze((rb.behavior as GazeBehavior).target, rb.endMs - rb.startMs);
            }
            if (elapsed >= rb.startMs && elapsed <= rb.endMs) activeIds.push(rb.id);
          } else if (rb.kind === 'speech') {
            if (!firedSpeech.has(rb.id) && elapsed >= rb.startMs) {
              firedSpeech.add(rb.id);
              const clip = prepared.get(rb.id)?.clip;
              if (clip) this.driver.speak(clip);
            }
            if (elapsed >= rb.startMs && elapsed <= rb.endMs) activeIds.push(rb.id);
          }
        }

        // Clamp ARKit blendshapes to [0,1]; leave head rotations to the driver.
        for (const name of Object.keys(acc)) {
          if (isArkitBlendshape(name)) acc[name] = clamp01(acc[name]);
        }

        this.driver.commitFrame(acc);
        this.emitFrame(elapsed, speaking, activeIds, acc);

        if (elapsed > timeline.durationMs + TAIL_MS) this.finish();
      });

      if (timeline.behaviors.length === 0) this.finish();
    });
  }

  /** Stop the current sequence and release the face. */
  stop(): void {
    this.stopped = true;
    this.driver.setFrameCallback(null);
    this.driver.clearAll();
    this.driver.stopSpeaking();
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
    activeIds: string[],
    acc: Record<string, number>,
  ): void {
    if (!this.cb.onFrame) return;
    const now = performance.now();
    if (now - this.lastEmit < FRAME_EMIT_INTERVAL_MS) return;
    this.lastEmit = now;
    const deltas: Record<string, number> = {};
    for (const k of Object.keys(acc)) deltas[k] = Math.round(acc[k] * 1000) / 1000;
    this.cb.onFrame({ elapsedMs: Math.round(elapsedMs), speaking, activeIds, deltas });
  }
}
