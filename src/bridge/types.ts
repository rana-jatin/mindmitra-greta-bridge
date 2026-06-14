/**
 * Shared BML behavior types for the bridge.
 *
 * The parser (`bml-parser.ts`) turns BML XML into these objects; the scheduler
 * (`bml-scheduler.ts`) resolves their sync points into an absolute ms timeline;
 * the realizer (`realizer.ts`) plays that timeline on the avatar.
 */

import type { FaceScheme, FaceUnit } from './fap-to-arkit';

export type { FaceScheme, FaceUnit } from './fap-to-arkit';

/**
 * BML sync points, in canonical order. Camel-cased here; the parser also
 * accepts the hyphenated XML spellings `stroke-start` / `stroke-end`.
 */
export type SyncPoint =
  | 'start'
  | 'ready'
  | 'strokeStart'
  | 'stroke'
  | 'strokeEnd'
  | 'relax'
  | 'end';

export const SYNC_POINTS: readonly SyncPoint[] = [
  'start',
  'ready',
  'strokeStart',
  'stroke',
  'strokeEnd',
  'relax',
  'end',
];

/**
 * Raw sync references exactly as written in the XML, e.g. `"0"`, `"1.5"`,
 * `"gaze1:end"`, `"gaze1:end+0.5"`. The scheduler interprets these.
 */
export type SyncRefs = Partial<Record<SyncPoint, string>>;

export type BehaviorKind = 'speech' | 'face' | 'gaze' | 'head';

export interface BaseBehavior {
  id: string;
  kind: BehaviorKind;
  sync: SyncRefs;
}

export interface SpeechBehavior extends BaseBehavior {
  kind: 'speech';
  text: string;
}

export interface FaceBehavior extends BaseBehavior {
  kind: 'face';
  /** Which mapping table the units belong to. */
  scheme: FaceScheme;
  /** AU/FAP codes + normalized amounts (+ optional laterality). */
  units: FaceUnit[];
}

export type GazeTarget = 'user' | 'away' | 'up' | 'down';

export interface GazeBehavior extends BaseBehavior {
  kind: 'gaze';
  target: GazeTarget;
}

export type HeadMotion = 'nod' | 'shake' | 'tilt';

export interface HeadBehavior extends BaseBehavior {
  kind: 'head';
  motion: HeadMotion;
  /** Number of nod/shake cycles. */
  repeats: number;
  /** Normalized amplitude in [0,1]. */
  amount: number;
}

export type Behavior = SpeechBehavior | FaceBehavior | GazeBehavior | HeadBehavior;

/** A parsed `<bml>` block: an id and its ordered behaviors. */
export interface BmlBlock {
  id: string;
  behaviors: Behavior[];
}
