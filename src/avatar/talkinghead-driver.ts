/**
 * TalkingHead driver: the only module that touches the avatar library.
 *
 * It exposes a tiny surface the realizer uses:
 *  - `commitFrame(record)` writes a whole face/head pose for the current frame
 *    via TalkingHead's `realtime` morph channel (immediate, no easing), and
 *    releases any morph it drove last frame but not this one.
 *  - `gaze(target, ms)` uses TalkingHead's public gaze methods (these compose
 *    with our head-rotation morphs, so a nod layers on top of eye contact).
 *  - `speak(clip)` / `buildSilentClip(...)` route speech through TalkingHead's
 *    lip-sync engine, which owns the mouth/jaw/visemes.
 *
 * INTEGRATION NOTE: `commitFrame` writes `head.mtAvatar[name].realtime`, the
 * library's documented immediate-value channel (priority above `system`, below
 * `fixed`). This is an internal field, so the dependency is pinned and isolated
 * here. The public `setFixedValue(name, value)` is the eased-hold fallback if a
 * future version changes the channel model.
 */

import { TalkingHead } from '@met4citizen/talkinghead';
import { AVATAR_BODY, AVATAR_URL, CAMERA_VIEW } from '../config';
import type { GazeTarget } from '../bridge/types';

/** Audio + word timing TalkingHead needs to lip-sync a `<speech>` behavior. */
export interface SpeechClip {
  audio: AudioBuffer;
  words: string[];
  wtimes: number[];
  wdurations: number[];
}

export type ProgressHandler = (loaded: number, total: number) => void;

export class TalkingHeadDriver {
  private head: TalkingHead | null = null;
  /** Morph names we currently drive via the realtime channel. */
  private driven = new Set<string>();
  private frameCb: ((dtMs: number) => void) | null = null;

  ready = false;

  /** Create the avatar and load the GLB. Resolves when it is on screen. */
  async init(container: HTMLElement, onprogress?: ProgressHandler): Promise<void> {
    const head = new TalkingHead(container, {
      cameraView: CAMERA_VIEW,
      lipsyncModules: ['en'],
      avatarMood: 'neutral',
      // Per-frame hook fired from inside TalkingHead's own render loop, so our
      // realtime writes land in the same frame they are applied.
      update: (dt: number) => this.frameCb?.(dt),
    });

    await head.showAvatar(
      { url: AVATAR_URL, body: AVATAR_BODY, avatarMood: 'neutral', lipsyncLang: 'en' },
      onprogress ? (e: ProgressEvent) => onprogress(e.loaded, e.total) : null,
    );

    this.head = head;
    this.ready = true;
  }

  get audioContext(): AudioContext | null {
    return this.head?.audioCtx ?? null;
  }

  /** Register a callback invoked once per animation frame (dt in ms). */
  setFrameCallback(fn: ((dtMs: number) => void) | null): void {
    this.frameCb = fn;
  }

  /**
   * Apply a full pose for this frame. Keys are ARKit blendshape names and/or
   * the head pseudo-morphs `headRotateX|Y|Z`. Per-morph min/max clamping is
   * handled by TalkingHead. Morphs driven last frame but absent now are
   * released back to the library's idle animation.
   */
  commitFrame(record: Record<string, number>): void {
    const head = this.head;
    if (!head) return;

    const next = new Set<string>();
    for (const name in record) {
      const slot = head.mtAvatar[name];
      if (!slot) continue;
      slot.realtime = record[name];
      slot.needsUpdate = true;
      next.add(name);
    }

    for (const name of this.driven) {
      if (next.has(name)) continue;
      const slot = head.mtAvatar[name];
      if (slot) {
        slot.realtime = null;
        slot.needsUpdate = true;
      }
    }

    this.driven = next;
  }

  /** Release every morph we drive, returning the face to TalkingHead's idle. */
  clearAll(): void {
    this.commitFrame({});
  }

  /** Point gaze; composes with head-rotation morphs from commitFrame. */
  gaze(target: GazeTarget, durationMs: number): void {
    const head = this.head;
    if (!head) return;
    const t = Math.max(300, Math.round(durationMs));
    switch (target) {
      case 'user':
        head.lookAtCamera(t);
        break;
      case 'away':
        head.lookAhead(t);
        break;
      case 'up':
        head.lookAt(Math.round(window.innerWidth / 2), 0, t);
        break;
      case 'down':
        head.lookAt(Math.round(window.innerWidth / 2), window.innerHeight, t);
        break;
    }
  }

  /** Play a speech clip; TalkingHead drives the mouth/jaw/visemes from it. */
  speak(clip: SpeechClip): void {
    this.head?.speakAudio(
      { audio: clip.audio, words: clip.words, wtimes: clip.wtimes, wdurations: clip.wdurations },
      { isRaw: true },
    );
  }

  /**
   * Build a SILENT clip from text for the keyless fallback: a zero-filled audio
   * buffer of the given duration plus evenly-distributed word timings. Fed to
   * `speak`, TalkingHead's lip-sync still produces phoneme-accurate (but mute)
   * mouth shapes. Returns null if the audio context is not ready.
   */
  buildSilentClip(text: string, durationMs: number): SpeechClip | null {
    const ctx = this.audioContext;
    if (!ctx) return null;
    const frames = Math.max(1, Math.round((ctx.sampleRate * durationMs) / 1000));
    const audio = ctx.createBuffer(1, frames, ctx.sampleRate);
    const words = text.split(/\s+/).filter(Boolean);
    const per = durationMs / Math.max(1, words.length);
    const wtimes = words.map((_, i) => Math.round(i * per));
    const wdurations = words.map(() => Math.max(60, Math.round(per)));
    return { audio, words, wtimes, wdurations };
  }

  /** Decode raw audio bytes (e.g. MP3 from the TTS server) into an AudioBuffer. */
  async decodeAudio(bytes: ArrayBuffer): Promise<AudioBuffer | null> {
    const ctx = this.audioContext;
    if (!ctx) return null;
    return ctx.decodeAudioData(bytes.slice(0));
  }

  stopSpeaking(): void {
    this.head?.stopSpeaking();
  }
}
