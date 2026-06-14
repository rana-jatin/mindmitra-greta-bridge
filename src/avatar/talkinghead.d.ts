/**
 * Minimal ambient types for `@met4citizen/talkinghead` (the package ships no
 * .d.ts). Only the surface this bridge uses is declared. The `mtAvatar` morph
 * channels (`realtime`/`fixed`/`system`) are the documented internal value
 * model we drive for frame-accurate control — see talkinghead-driver.ts.
 */
declare module '@met4citizen/talkinghead' {
  /** One morph-target's animation state inside TalkingHead. */
  interface MorphSlot {
    /** Applied immediately, overrides everything except `fixed`; `null` releases. */
    realtime: number | null;
    /** Eased hold; `null` releases. */
    fixed: number | null;
    /** System value that overrides animations. */
    system: number | null;
    /** Must be set true after changing a channel for the change to take effect. */
    needsUpdate: boolean;
    /** Last applied influence (read-only for our purposes). */
    applied: number;
    value: number;
  }

  export interface TalkingHeadOptions {
    cameraView?: string;
    lipsyncModules?: string[];
    avatarMood?: string;
    /** Per-frame hook; `dt` is ms since the previous frame. */
    update?: (dt: number) => void;
    [key: string]: unknown;
  }

  export interface AvatarConfig {
    url: string;
    body?: 'M' | 'F';
    avatarMood?: string;
    lipsyncLang?: string;
    [key: string]: unknown;
  }

  export interface SpeakAudioPayload {
    audio: AudioBuffer;
    words?: string[];
    wtimes?: number[];
    wdurations?: number[];
    visemes?: string[];
    vtimes?: number[];
    vdurations?: number[];
    [key: string]: unknown;
  }

  export class TalkingHead {
    constructor(node: HTMLElement, opt?: TalkingHeadOptions);
    /** Animatable morph-target / pseudo-morph channels, keyed by name. */
    mtAvatar: Record<string, MorphSlot | undefined>;
    audioCtx: AudioContext;
    opt: TalkingHeadOptions;
    showAvatar(
      avatar: AvatarConfig,
      onprogress?: ((e: ProgressEvent) => void) | null,
    ): Promise<void>;
    setValue(mt: string, val: number | null, ms?: number | null): void;
    setFixedValue(mt: string, val: number | null, ms?: number | null): void;
    setMood(s: string): void;
    speakAudio(
      payload: SpeakAudioPayload,
      opt?: Record<string, unknown> | null,
      onsubtitles?: unknown,
    ): void;
    speakText(s: string, opt?: Record<string, unknown> | null): void;
    playGesture(name: string, dur?: number, mirror?: boolean, ms?: number): void;
    lookAt(x: number | null, y: number | null, t: number): void;
    lookAtCamera(t: number): void;
    lookAhead(t: number): void;
    makeEyeContact(t: number): void;
    stopSpeaking(): void;
    start(): void;
    stop(): void;
  }
}
