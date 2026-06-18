/**
 * FAP / FACS -> ARKit conversion.
 *
 * Turns a FACS Action Unit or MPEG-4 FAP (with a normalized intensity) into a
 * list of ARKit blendshape deltas, and merges many deltas into one face pose.
 * The mapping data lives in `fap-arkit-map.ts`; this module is the logic.
 *
 * See the module header of `fap-arkit-map.ts` and `docs/fap-arkit-mapping.md`
 * for conventions (normalized amounts, gains, laterality). This is a
 * representative v1 subset, not an exhaustive MPEG-4 / FACS implementation.
 */

import { clamp01, type ArkitBlendshape, type ArkitDelta, type ArkitMap } from './arkit';
import {
  DEFAULT_FAPU,
  FACS_TO_ARKIT,
  FAP_TO_ARKIT,
  type FaceMapEntry,
  type FapuTable,
  type TargetSpec,
} from './fap-arkit-map';
import type { FapFrame } from './fap-frame';

/** Laterality filter for unilateral units (a wink, a one-sided brow raise). */
export type Side = 'left' | 'right' | 'center';

/** Which mapping table to use for a <face> behavior. */
export type FaceScheme = 'facs' | 'fap';

/** One source unit: an AU/FAP code with a normalized amount and optional side. */
export interface FaceUnit {
  code: number;
  /** Normalized intensity: [0,1] unipolar, [-1,1] for bipolar params. */
  amount: number;
  side?: Side;
}

function keep(target: TargetSpec, sideFilter?: Side): boolean {
  if (!sideFilter) return true;
  return target.side === sideFilter || target.side === 'center' || target.side === undefined;
}

/** Expand one mapping entry at a given (possibly signed) amount into deltas. */
function expand(entry: FaceMapEntry, amount: number, sideFilter?: Side): ArkitDelta[] {
  let targets: TargetSpec[];
  let magnitude: number;
  if (amount >= 0) {
    targets = entry.targets;
    magnitude = amount;
  } else if (entry.negTargets) {
    targets = entry.negTargets;
    magnitude = -amount;
  } else {
    // Negative amount on a unipolar parameter has no meaning.
    return [];
  }
  const out: ArkitDelta[] = [];
  for (const t of targets) {
    if (!keep(t, sideFilter)) continue;
    out.push({ name: t.name, value: clamp01(magnitude * t.gain) });
  }
  return out;
}

/**
 * Convert a FACS Action Unit to ARKit deltas. Unknown AUs return `[]` so a
 * stream with units we don't model degrades gracefully rather than throwing.
 */
export function facsToArkit(au: number, amount: number, side?: Side): ArkitDelta[] {
  const entry = FACS_TO_ARKIT[au];
  if (!entry) return [];
  return expand(entry, amount, side);
}

/**
 * Convert an MPEG-4 FAP to ARKit deltas. Unknown FAPs return `[]`.
 * `amount` must already be normalized (see `normalizeFapu`).
 */
export function fapToArkit(fap: number, amount: number, side?: Side): ArkitDelta[] {
  const entry = FAP_TO_ARKIT[fap];
  if (!entry) return [];
  return expand(entry, amount, side);
}

/**
 * Sum any number of delta lists into a single face pose, clamping each
 * blendshape into [0,1]. Co-activated targets (e.g. AU6 + AU12 both nudging
 * cheekSquint) add up before clamping, which is what produces a natural
 * combined expression.
 */
export function mergeDeltas(...lists: ArkitDelta[][]): ArkitMap {
  const out: ArkitMap = {};
  for (const list of lists) {
    for (const d of list) {
      out[d.name] = (out[d.name] ?? 0) + d.value;
    }
  }
  for (const name of Object.keys(out) as ArkitBlendshape[]) {
    out[name] = clamp01(out[name]!);
  }
  return out;
}

/**
 * High-level convenience used by the realizer: convert a whole <face> behavior
 * (a scheme + a list of AU/FAP units) into one merged ARKit pose.
 */
export function faceUnitsToArkit(scheme: FaceScheme, units: FaceUnit[]): ArkitMap {
  const lists = units.map((u) =>
    scheme === 'facs' ? facsToArkit(u.code, u.amount, u.side) : fapToArkit(u.code, u.amount, u.side),
  );
  return mergeDeltas(...lists);
}

/**
 * Convert a raw MPEG-4 FAP value into the normalized intensity this module
 * expects. Raw FAPs are integer multiples of FAPU/1024, where the FAPU
 * magnitude is defined per face model in the MPEG-4 FDP. An adapter feeding a
 * real Greta FAP stream supplies the model's FAPU magnitude and a reference
 * maximum deflection.
 *
 * v1 NOTE: defaults assume a full expressive deflection equals one FAPU. Real
 * normalization is model-specific; this is the documented hook for that work.
 */
export function normalizeFapu(
  rawFap: number,
  fapuMagnitude = 1,
  refMaxDeflection = 1,
): number {
  const displacement = (rawFap / 1024) * fapuMagnitude;
  return displacement / refMaxDeflection;
}

/**
 * Convert a whole decoded FAP frame (sparse FAP id -> raw value) into one merged
 * ARKit pose. Each FAP is normalized via {@link normalizeFapu} using its group's
 * calibration from `fapu` (defaults to {@link DEFAULT_FAPU}), then mapped through
 * the FAP table. Unknown FAPs (including the MPEG-4 group-1 viseme/expression
 * FAPs we leave to TalkingHead's lip-sync) are skipped. This is the path that
 * brings Greta's per-frame facial dynamics onto the avatar — and the one that
 * finally exercises the `normalizeFapu` hook with a real per-model FAPU table.
 */
export function fapFrameToArkit(frame: FapFrame, fapu: FapuTable = DEFAULT_FAPU): ArkitMap {
  const lists: ArkitDelta[][] = [];
  for (const [fapId, raw] of frame.values) {
    const entry = FAP_TO_ARKIT[fapId];
    if (!entry) continue; // unmodeled / group-1 FAP -> degrade gracefully
    const { magnitude, refDeflection } = fapu[entry.fapu];
    const amount = normalizeFapu(raw, magnitude, refDeflection);
    // Each FAP entry already carries its own laterality, so no side filter here.
    lists.push(fapToArkit(fapId, amount));
  }
  return mergeDeltas(...lists);
}
