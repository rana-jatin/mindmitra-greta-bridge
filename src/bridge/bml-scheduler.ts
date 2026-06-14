/**
 * BML scheduler: resolve sync points into an absolute millisecond timeline.
 *
 * Each behavior declares up to seven sync points (start, ready, stroke-start,
 * stroke, stroke-end, relax, end). A sync attribute is either:
 *   - a number of seconds          e.g. start="1.5"
 *   - a reference to another point  e.g. start="gaze1:end" or "nod2:end+1.0"
 *   - omitted (filled from per-kind defaults relative to the behavior's start)
 *
 * Resolution is an iterative fixpoint: each pass resolves any references whose
 * targets are now known and fills defaults for behaviors whose start is known,
 * so a defaulted/derived value can satisfy a downstream reference on the next
 * pass. Unresolvable references (dangling targets or cycles) throw.
 */

import type { Behavior, BehaviorKind, BmlBlock, SpeechBehavior, SyncPoint } from './types';
import { SYNC_POINTS } from './types';

export class SchedulerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchedulerError';
  }
}

export interface ResolvedBehavior {
  id: string;
  kind: BehaviorKind;
  /** All seven sync points resolved to absolute ms. */
  sync: Record<SyncPoint, number>;
  startMs: number;
  endMs: number;
  /** The source behavior (payload for the realizer). */
  behavior: Behavior;
}

export interface ResolvedTimeline {
  blockId: string;
  behaviors: ResolvedBehavior[];
  /** Latest end across all behaviors. */
  durationMs: number;
}

export interface SchedulerOptions {
  /** Real speech durations in ms, keyed by behavior id (from TTS pre-synthesis). */
  speechDurations?: Record<string, number>;
  /** Override the default total duration (ms) for a behavior kind. */
  phaseDurations?: Partial<Record<BehaviorKind, number>>;
  /** Duration of one nod/shake cycle in ms (head total = cycle * repeats). */
  headCycleMs?: number;
}

const DEFAULT_DURATION_MS: Record<BehaviorKind, number> = {
  face: 1500,
  gaze: 1000,
  head: 700,
  speech: 1200,
};

const DEFAULT_HEAD_CYCLE_MS = 700;

/** Fractional placement of intermediate sync points within [start, end]. */
const FRACTIONS: Record<BehaviorKind, Record<Exclude<SyncPoint, 'start' | 'end'>, number>> = {
  face: { ready: 0.18, strokeStart: 0.22, stroke: 0.35, strokeEnd: 0.65, relax: 0.8 },
  gaze: { ready: 0.15, strokeStart: 0.2, stroke: 0.3, strokeEnd: 0.55, relax: 0.75 },
  head: { ready: 0.1, strokeStart: 0.15, stroke: 0.45, strokeEnd: 0.75, relax: 0.88 },
  speech: { ready: 0.04, strokeStart: 0.05, stroke: 0.5, strokeEnd: 0.92, relax: 0.96 },
};

interface Slot {
  abs?: number;
  ref?: { id: string; point: SyncPoint; offsetMs: number };
  value?: number;
}

const NUMBER_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)$/;
const REF_RE =
  /^([A-Za-z_][\w-]*):(start|ready|stroke-start|stroke|stroke-end|relax|end)\s*([+-]\s*(?:\d+\.?\d*|\.\d+))?$/;

const HYPHEN_TO_CAMEL: Record<string, SyncPoint> = {
  'stroke-start': 'strokeStart',
  'stroke-end': 'strokeEnd',
};

function secToMs(seconds: string): number {
  return Math.round(parseFloat(seconds) * 1000);
}

/** Classify a raw sync expression into an absolute ms value or a reference. */
function classify(raw: string): Slot {
  if (NUMBER_RE.test(raw)) {
    return { abs: secToMs(raw) };
  }
  const m = REF_RE.exec(raw);
  if (m) {
    const point = (HYPHEN_TO_CAMEL[m[2]] ?? m[2]) as SyncPoint;
    const offsetMs = m[3] ? Math.round(parseFloat(m[3].replace(/\s+/g, '')) * 1000) : 0;
    return { ref: { id: m[1], point, offsetMs } };
  }
  throw new SchedulerError(`Unrecognized sync expression: "${raw}"`);
}

function defaultDuration(behavior: Behavior, opts: SchedulerOptions): number {
  if (behavior.kind === 'head') {
    const cycle = opts.headCycleMs ?? DEFAULT_HEAD_CYCLE_MS;
    return cycle * Math.max(1, behavior.repeats);
  }
  if (behavior.kind === 'speech') {
    const injected = opts.speechDurations?.[behavior.id];
    if (injected != null) return injected;
    return estimateSpeechMs(behavior);
  }
  return opts.phaseDurations?.[behavior.kind] ?? DEFAULT_DURATION_MS[behavior.kind];
}

/** Rough spoken duration from word count when no TTS timing is available. */
export function estimateSpeechMs(behavior: SpeechBehavior): number {
  const words = behavior.text.split(/\s+/).filter(Boolean).length;
  return 400 + words * 320;
}

export function scheduleBml(block: BmlBlock, opts: SchedulerOptions = {}): ResolvedTimeline {
  const byId = new Map<string, Behavior>();
  for (const b of block.behaviors) byId.set(b.id, b);

  // Seed slots for every behavior / sync point.
  const slots = new Map<string, Record<SyncPoint, Slot>>();
  for (const b of block.behaviors) {
    const rec = {} as Record<SyncPoint, Slot>;
    for (const p of SYNC_POINTS) {
      const raw = b.sync[p];
      const slot = raw != null ? classify(raw) : {};
      if (slot.ref && !byId.has(slot.ref.id)) {
        throw new SchedulerError(
          `Behavior "${b.id}" references unknown behavior "${slot.ref.id}" in ${p}="${raw}".`,
        );
      }
      rec[p] = slot;
    }
    slots.set(b.id, rec);
  }

  const maxIter = block.behaviors.length * 2 + 10;
  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;

    // Pass 1: resolve absolute values and references whose targets are known.
    for (const b of block.behaviors) {
      const rec = slots.get(b.id)!;
      for (const p of SYNC_POINTS) {
        const slot = rec[p];
        if (slot.value !== undefined) continue;
        if (slot.abs !== undefined) {
          slot.value = slot.abs;
          changed = true;
        } else if (slot.ref) {
          const target = slots.get(slot.ref.id)![slot.ref.point];
          if (target.value !== undefined) {
            slot.value = target.value + slot.ref.offsetMs;
            changed = true;
          }
        }
      }
    }

    // Pass 2: anchor + default-fill behaviors whose start is (now) known.
    for (const b of block.behaviors) {
      const rec = slots.get(b.id)!;
      const startSlot = rec.start;

      // A start with neither abs nor ref defaults to 0 (block-relative origin).
      if (startSlot.value === undefined && startSlot.abs === undefined && !startSlot.ref) {
        startSlot.value = 0;
        changed = true;
      }
      const start = startSlot.value;
      if (start === undefined) continue; // start arrives via an unresolved ref

      // Derive end if it isn't pinned (explicitly or by reference).
      const endSlot = rec.end;
      if (endSlot.value === undefined) {
        if (endSlot.ref) continue; // wait for the reference to resolve
        endSlot.value = start + defaultDuration(b, opts);
        changed = true;
      }
      const end = endSlot.value;

      // Fill any intermediate point that is neither pinned nor referenced.
      const frac = FRACTIONS[b.kind];
      for (const p of ['ready', 'strokeStart', 'stroke', 'strokeEnd', 'relax'] as const) {
        const slot = rec[p];
        if (slot.value === undefined && slot.abs === undefined && !slot.ref) {
          slot.value = Math.round(start + frac[p] * (end - start));
          changed = true;
        }
      }
    }

    if (!changed) break;
  }

  // Assemble + validate: any still-unresolved slot is a cycle or dangling ref.
  const resolved: ResolvedBehavior[] = [];
  let durationMs = 0;
  for (const b of block.behaviors) {
    const rec = slots.get(b.id)!;
    const sync = {} as Record<SyncPoint, number>;
    for (const p of SYNC_POINTS) {
      const v = rec[p].value;
      if (v === undefined) {
        throw new SchedulerError(
          `Could not resolve ${p} for behavior "${b.id}" — check for a cyclic or dangling sync reference.`,
        );
      }
      sync[p] = v;
    }

    // Clamp to >= 0 and enforce non-decreasing ordering across the seven points.
    let prev = 0;
    for (const p of SYNC_POINTS) {
      sync[p] = Math.max(prev, Math.max(0, sync[p]));
      prev = sync[p];
    }

    resolved.push({
      id: b.id,
      kind: b.kind,
      sync,
      startMs: sync.start,
      endMs: sync.end,
      behavior: b,
    });
    durationMs = Math.max(durationMs, sync.end);
  }

  return { blockId: block.id, behaviors: resolved, durationMs };
}
