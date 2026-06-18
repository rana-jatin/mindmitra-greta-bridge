/**
 * Mapping data: FACS Action Units and MPEG-4 FAPs -> ARKit-52 blendshapes.
 *
 * This is a **representative v1 subset, not exhaustive.** It covers the facial
 * groups relevant to expression dynamics and listener behavior (eyebrows,
 * eyelids, cheeks, jaw, lip corners/mouth, nose). Eyeball-rotation FAPs/AUs and
 * head-pose FAPs are intentionally omitted here — they are handled by <gaze>
 * and <head> in the realizer, not by the blendshape converter.
 *
 * Every entry carries a `note` documenting the rationale. The same mappings are
 * written up in `docs/fap-arkit-mapping.md`.
 *
 * Conventions
 * - `amount` reaching the converter is a NORMALIZED intensity:
 *     - [0, 1] for unipolar parameters (e.g. smile, jaw open), and
 *     - [-1, 1] for bipolar parameters that have `negTargets` (e.g. jaw shift).
 *   Converting raw MPEG-4 FAPU units (1/1024 of a FAPU) into this normalized
 *   intensity is an upstream concern; `fapToArkit` exposes a `normalizeFapu`
 *   helper for adapters that receive raw Greta FAP streams.
 * - `gain` scales a full-intensity (amount = 1) parameter onto a blendshape
 *   influence. Primary targets sit near 0.8-1.0; secondary/co-activated targets
 *   are smaller so combined expressions stay natural after `mergeDeltas`.
 * - `side` lets unilateral AUs/FAPs (e.g. a wink, a one-sided brow raise) emit
 *   only the matching half. `center` targets are always emitted.
 */

import type { ArkitBlendshape } from './arkit';

/** One ARKit target a unit drives, with its scaling and laterality. */
export interface TargetSpec {
  name: ArkitBlendshape;
  gain: number;
  side?: 'left' | 'right' | 'center';
}

/** A mapping entry for one AU or FAP. */
export interface FaceMapEntry {
  /** Targets driven for a positive amount. */
  targets: TargetSpec[];
  /** Targets driven for a negative amount (bipolar params only). */
  negTargets?: TargetSpec[];
  /** Human-readable name of the source unit. */
  label: string;
  /** Rationale for the mapping (mirrored in docs). */
  note: string;
}

const L = 'left' as const;
const R = 'right' as const;
const C = 'center' as const;

/**
 * FACS Action Unit -> ARKit. BML <face type="faceFacs"> is the common case, so
 * this is the better-developed table. Keys are AU numbers.
 */
export const FACS_TO_ARKIT: Record<number, FaceMapEntry> = {
  1: {
    label: 'Inner Brow Raiser',
    note: 'Inner brow lift is the dedicated browInnerUp shape.',
    targets: [{ name: 'browInnerUp', gain: 1.0, side: C }],
  },
  2: {
    label: 'Outer Brow Raiser',
    note: 'Outer brow lift maps to the two outer-brow shapes.',
    targets: [
      { name: 'browOuterUpLeft', gain: 1.0, side: L },
      { name: 'browOuterUpRight', gain: 1.0, side: R },
    ],
  },
  4: {
    label: 'Brow Lowerer',
    note: 'Brow knit/lower; a touch of inner-up is suppressed implicitly by merge.',
    targets: [
      { name: 'browDownLeft', gain: 1.0, side: L },
      { name: 'browDownRight', gain: 1.0, side: R },
    ],
  },
  5: {
    label: 'Upper Lid Raiser',
    note: 'Widened eyes = eyeWide; used for surprise/alertness.',
    targets: [
      { name: 'eyeWideLeft', gain: 1.0, side: L },
      { name: 'eyeWideRight', gain: 1.0, side: R },
    ],
  },
  6: {
    label: 'Cheek Raiser',
    note: 'Duchenne marker: cheek raise + slight lid squint. Pairs with AU12 for a genuine smile.',
    targets: [
      { name: 'cheekSquintLeft', gain: 1.0, side: L },
      { name: 'cheekSquintRight', gain: 1.0, side: R },
      { name: 'eyeSquintLeft', gain: 0.35, side: L },
      { name: 'eyeSquintRight', gain: 0.35, side: R },
    ],
  },
  7: {
    label: 'Lid Tightener',
    note: 'Lid tightening without cheek raise.',
    targets: [
      { name: 'eyeSquintLeft', gain: 0.9, side: L },
      { name: 'eyeSquintRight', gain: 0.9, side: R },
    ],
  },
  9: {
    label: 'Nose Wrinkler',
    note: 'Disgust nose wrinkle; co-raises upper lip slightly.',
    targets: [
      { name: 'noseSneerLeft', gain: 1.0, side: L },
      { name: 'noseSneerRight', gain: 1.0, side: R },
      { name: 'mouthUpperUpLeft', gain: 0.25, side: L },
      { name: 'mouthUpperUpRight', gain: 0.25, side: R },
    ],
  },
  10: {
    label: 'Upper Lip Raiser',
    note: 'Raises the upper lip (sneer/contempt component).',
    targets: [
      { name: 'mouthUpperUpLeft', gain: 0.9, side: L },
      { name: 'mouthUpperUpRight', gain: 0.9, side: R },
    ],
  },
  12: {
    label: 'Lip Corner Puller',
    note: 'The smile. Lip corners up; small cheek co-activation for realism.',
    targets: [
      { name: 'mouthSmileLeft', gain: 1.0, side: L },
      { name: 'mouthSmileRight', gain: 1.0, side: R },
      { name: 'cheekSquintLeft', gain: 0.25, side: L },
      { name: 'cheekSquintRight', gain: 0.25, side: R },
    ],
  },
  14: {
    label: 'Dimpler',
    note: 'Corner tightening inward = dimple shapes.',
    targets: [
      { name: 'mouthDimpleLeft', gain: 0.9, side: L },
      { name: 'mouthDimpleRight', gain: 0.9, side: R },
    ],
  },
  15: {
    label: 'Lip Corner Depressor',
    note: 'The frown; lip corners pulled down.',
    targets: [
      { name: 'mouthFrownLeft', gain: 1.0, side: L },
      { name: 'mouthFrownRight', gain: 1.0, side: R },
    ],
  },
  16: {
    label: 'Lower Lip Depressor',
    note: 'Pulls the lower lip down, exposing lower teeth.',
    targets: [
      { name: 'mouthLowerDownLeft', gain: 0.9, side: L },
      { name: 'mouthLowerDownRight', gain: 0.9, side: R },
    ],
  },
  17: {
    label: 'Chin Raiser',
    note: 'Chin boss pushes lower lip up = mouthShrugLower.',
    targets: [{ name: 'mouthShrugLower', gain: 0.9, side: C }],
  },
  18: {
    label: 'Lip Pucker',
    note: 'Pursed lips = mouthPucker.',
    targets: [{ name: 'mouthPucker', gain: 0.9, side: C }],
  },
  20: {
    label: 'Lip Stretcher',
    note: 'Horizontal lip stretch (fear/grimace).',
    targets: [
      { name: 'mouthStretchLeft', gain: 0.9, side: L },
      { name: 'mouthStretchRight', gain: 0.9, side: R },
    ],
  },
  22: {
    label: 'Lip Funneler',
    note: 'Funnel/trumpet lips = mouthFunnel.',
    targets: [{ name: 'mouthFunnel', gain: 0.9, side: C }],
  },
  23: {
    label: 'Lip Tightener',
    note: 'Tightened, narrowed lips = mouthPress.',
    targets: [
      { name: 'mouthPressLeft', gain: 0.9, side: L },
      { name: 'mouthPressRight', gain: 0.9, side: R },
    ],
  },
  24: {
    label: 'Lip Pressor',
    note: 'Lips pressed together; press shapes + slight close.',
    targets: [
      { name: 'mouthPressLeft', gain: 0.8, side: L },
      { name: 'mouthPressRight', gain: 0.8, side: R },
      { name: 'mouthClose', gain: 0.3, side: C },
    ],
  },
  25: {
    label: 'Lips Part',
    note: 'Lips parted with little/no jaw drop; modeled as a small jaw open.',
    targets: [{ name: 'jawOpen', gain: 0.2, side: C }],
  },
  26: {
    label: 'Jaw Drop',
    note: 'Jaw lowers = jawOpen.',
    targets: [{ name: 'jawOpen', gain: 0.9, side: C }],
  },
  27: {
    label: 'Mouth Stretch',
    note: 'Maximal jaw stretch = full jawOpen.',
    targets: [{ name: 'jawOpen', gain: 1.0, side: C }],
  },
  28: {
    label: 'Lip Suck',
    note: 'Lips rolled inward = mouthRoll upper+lower.',
    targets: [
      { name: 'mouthRollLower', gain: 0.8, side: C },
      { name: 'mouthRollUpper', gain: 0.8, side: C },
    ],
  },
  43: {
    label: 'Eyes Closed',
    note: 'Sustained eye closure = full blink on both eyes.',
    targets: [
      { name: 'eyeBlinkLeft', gain: 1.0, side: L },
      { name: 'eyeBlinkRight', gain: 1.0, side: R },
    ],
  },
  45: {
    label: 'Blink',
    note: 'Blink = both eyelids close (transient; driven by the realizer envelope).',
    targets: [
      { name: 'eyeBlinkLeft', gain: 1.0, side: L },
      { name: 'eyeBlinkRight', gain: 1.0, side: R },
    ],
  },
  46: {
    label: 'Wink',
    note: 'Unilateral closure. Default left; pass side to choose. Uses side filtering.',
    targets: [
      { name: 'eyeBlinkLeft', gain: 1.0, side: L },
      { name: 'eyeBlinkRight', gain: 1.0, side: R },
    ],
  },
};

/**
 * MPEG-4 FAP -> ARKit. Greta emits low-level FAPs; this maps the facial-group
 * FAPs (3-62) onto ARKit. Keys are FAP numbers. Each entry also records the
 * FAPU it is measured in (for `normalizeFapu`).
 */
export interface FapMapEntry extends FaceMapEntry {
  /** MPEG-4 Facial Animation Parameter Unit the raw FAP is expressed in. */
  fapu: 'MNS' | 'MW' | 'ENS' | 'ES' | 'IRISD' | 'AU';
}

export const FAP_TO_ARKIT: Record<number, FapMapEntry> = {
  3: {
    label: 'open_jaw',
    fapu: 'MNS',
    note: 'Vertical jaw opening = jawOpen.',
    targets: [{ name: 'jawOpen', gain: 1.0, side: C }],
  },
  5: {
    label: 'raise_b_midlip',
    fapu: 'MNS',
    note: 'Bottom mid-lip up = chin/shrug raise of the lower lip.',
    targets: [{ name: 'mouthShrugLower', gain: 0.8, side: C }],
  },
  6: {
    label: 'stretch_l_cornerlip',
    fapu: 'MW',
    note: 'Left corner stretched outward.',
    targets: [{ name: 'mouthStretchLeft', gain: 0.9, side: L }],
  },
  7: {
    label: 'stretch_r_cornerlip',
    fapu: 'MW',
    note: 'Right corner stretched outward.',
    targets: [{ name: 'mouthStretchRight', gain: 0.9, side: R }],
  },
  8: {
    label: 'lower_t_lip_lm',
    fapu: 'MNS',
    note: 'Top-left lip lowering reads as upper-lip raise inverse; modeled as upper-up.',
    targets: [{ name: 'mouthUpperUpLeft', gain: 0.7, side: L }],
  },
  9: {
    label: 'lower_t_lip_rm',
    fapu: 'MNS',
    note: 'Top-right lip lowering; modeled as upper-up right.',
    targets: [{ name: 'mouthUpperUpRight', gain: 0.7, side: R }],
  },
  10: {
    label: 'raise_b_lip_lm',
    fapu: 'MNS',
    note: 'Bottom-left lip raise/lower exposes lower teeth = lowerDown left.',
    targets: [{ name: 'mouthLowerDownLeft', gain: 0.8, side: L }],
  },
  11: {
    label: 'raise_b_lip_rm',
    fapu: 'MNS',
    note: 'Bottom-right lip = lowerDown right.',
    targets: [{ name: 'mouthLowerDownRight', gain: 0.8, side: R }],
  },
  12: {
    label: 'raise_l_cornerlip',
    fapu: 'MNS',
    note: 'Left corner up = left half of the smile.',
    targets: [{ name: 'mouthSmileLeft', gain: 1.0, side: L }],
  },
  13: {
    label: 'raise_r_cornerlip',
    fapu: 'MNS',
    note: 'Right corner up = right half of the smile.',
    targets: [{ name: 'mouthSmileRight', gain: 1.0, side: R }],
  },
  14: {
    label: 'thrust_jaw',
    fapu: 'MNS',
    note: 'Jaw thrust forward = jawForward.',
    targets: [{ name: 'jawForward', gain: 0.9, side: C }],
  },
  15: {
    label: 'shift_jaw',
    fapu: 'MW',
    note: 'Bipolar lateral jaw shift: positive=right, negative=left.',
    targets: [{ name: 'jawRight', gain: 0.9, side: C }],
    negTargets: [{ name: 'jawLeft', gain: 0.9, side: C }],
  },
  16: {
    label: 'push_b_lip',
    fapu: 'MNS',
    note: 'Bottom lip protrusion = lower-lip roll out (modeled with roll lower).',
    targets: [{ name: 'mouthRollLower', gain: 0.7, side: C }],
  },
  17: {
    label: 'push_t_lip',
    fapu: 'MNS',
    note: 'Top lip protrusion = upper-lip roll.',
    targets: [{ name: 'mouthRollUpper', gain: 0.7, side: C }],
  },
  18: {
    label: 'depress_chin',
    fapu: 'MNS',
    note: 'Chin depression = mouthShrugLower (chin boss).',
    targets: [{ name: 'mouthShrugLower', gain: 0.7, side: C }],
  },
  19: {
    label: 'close_t_l_eyelid',
    fapu: 'IRISD',
    note: 'Top-left eyelid closing = left blink (top lid dominates).',
    targets: [{ name: 'eyeBlinkLeft', gain: 1.0, side: L }],
  },
  20: {
    label: 'close_t_r_eyelid',
    fapu: 'IRISD',
    note: 'Top-right eyelid closing = right blink.',
    targets: [{ name: 'eyeBlinkRight', gain: 1.0, side: R }],
  },
  21: {
    label: 'close_b_l_eyelid',
    fapu: 'IRISD',
    note: 'Bottom-left eyelid raise = left squint (lower lid).',
    targets: [{ name: 'eyeSquintLeft', gain: 0.8, side: L }],
  },
  22: {
    label: 'close_b_r_eyelid',
    fapu: 'IRISD',
    note: 'Bottom-right eyelid raise = right squint.',
    targets: [{ name: 'eyeSquintRight', gain: 0.8, side: R }],
  },
  31: {
    label: 'raise_l_i_eyebrow',
    fapu: 'ENS',
    note: 'Left inner brow up; inner-up is shared (browInnerUp), so half gain per side.',
    targets: [{ name: 'browInnerUp', gain: 0.6, side: L }],
  },
  32: {
    label: 'raise_r_i_eyebrow',
    fapu: 'ENS',
    note: 'Right inner brow up; shares browInnerUp.',
    targets: [{ name: 'browInnerUp', gain: 0.6, side: R }],
  },
  33: {
    label: 'raise_l_m_eyebrow',
    fapu: 'ENS',
    note: 'Left mid brow up = between inner and outer; routed to outer-up left.',
    targets: [{ name: 'browOuterUpLeft', gain: 0.7, side: L }],
  },
  34: {
    label: 'raise_r_m_eyebrow',
    fapu: 'ENS',
    note: 'Right mid brow up = outer-up right.',
    targets: [{ name: 'browOuterUpRight', gain: 0.7, side: R }],
  },
  35: {
    label: 'raise_l_o_eyebrow',
    fapu: 'ENS',
    note: 'Left outer brow up = browOuterUpLeft.',
    targets: [{ name: 'browOuterUpLeft', gain: 1.0, side: L }],
  },
  36: {
    label: 'raise_r_o_eyebrow',
    fapu: 'ENS',
    note: 'Right outer brow up = browOuterUpRight.',
    targets: [{ name: 'browOuterUpRight', gain: 1.0, side: R }],
  },
  37: {
    label: 'squeeze_l_eyebrow',
    fapu: 'ES',
    note: 'Left brow knit inward/down = browDownLeft.',
    targets: [{ name: 'browDownLeft', gain: 1.0, side: L }],
  },
  38: {
    label: 'squeeze_r_eyebrow',
    fapu: 'ES',
    note: 'Right brow knit = browDownRight.',
    targets: [{ name: 'browDownRight', gain: 1.0, side: R }],
  },
  39: {
    label: 'puff_l_cheek',
    fapu: 'ES',
    note: 'Left cheek puff. ARKit cheekPuff is bilateral; emit on left filter.',
    targets: [{ name: 'cheekPuff', gain: 0.9, side: L }],
  },
  40: {
    label: 'puff_r_cheek',
    fapu: 'ES',
    note: 'Right cheek puff.',
    targets: [{ name: 'cheekPuff', gain: 0.9, side: R }],
  },
  41: {
    label: 'lift_l_cheek',
    fapu: 'ENS',
    note: 'Left cheek lift = cheekSquintLeft (smile cheek).',
    targets: [{ name: 'cheekSquintLeft', gain: 0.9, side: L }],
  },
  42: {
    label: 'lift_r_cheek',
    fapu: 'ENS',
    note: 'Right cheek lift = cheekSquintRight.',
    targets: [{ name: 'cheekSquintRight', gain: 0.9, side: R }],
  },
  53: {
    label: 'stretch_l_cornerlip_o',
    fapu: 'MW',
    note: 'Outer left corner stretch (reinforces FAP6).',
    targets: [{ name: 'mouthStretchLeft', gain: 0.6, side: L }],
  },
  54: {
    label: 'stretch_r_cornerlip_o',
    fapu: 'MW',
    note: 'Outer right corner stretch.',
    targets: [{ name: 'mouthStretchRight', gain: 0.6, side: R }],
  },
  55: {
    label: 'raise_l_cornerlip_o',
    fapu: 'MNS',
    note: 'Outer left corner raise (reinforces the smile).',
    targets: [{ name: 'mouthSmileLeft', gain: 0.6, side: L }],
  },
  56: {
    label: 'raise_r_cornerlip_o',
    fapu: 'MNS',
    note: 'Outer right corner raise.',
    targets: [{ name: 'mouthSmileRight', gain: 0.6, side: R }],
  },
  61: {
    label: 'stretch_l_nose',
    fapu: 'ENS',
    note: 'Left nostril/nose stretch = noseSneerLeft.',
    targets: [{ name: 'noseSneerLeft', gain: 0.8, side: L }],
  },
  62: {
    label: 'stretch_r_nose',
    fapu: 'ENS',
    note: 'Right nose stretch = noseSneerRight.',
    targets: [{ name: 'noseSneerRight', gain: 0.8, side: R }],
  },
};

/** The MPEG-4 FAP Units a raw FAP value can be expressed in. */
export type FapuGroup = FapMapEntry['fapu'];

/** Calibration for one FAPU group, consumed by `normalizeFapu`. */
export interface FapuParams {
  /** Size of one FAPU in the avatar's normalized space (model-specific). */
  magnitude: number;
  /** Displacement (same space) that reads as full intensity, amount = 1. */
  refDeflection: number;
}

/** Per-group FAPU calibration: how a raw FAP stream normalizes to [0,1]/[-1,1]. */
export type FapuTable = Record<FapuGroup, FapuParams>;

/**
 * Default FAPU calibration — the avatar's MPEG-4 Facial Definition Parameters.
 *
 * Raw FAPs arrive as integer multiples of FAPU/1024; `normalizeFapu(raw, mag,
 * ref)` turns them into the normalized intensity the converter expects.
 * `magnitude` is kept at 1 (one FAPU == one normalized unit of displacement) and
 * `refDeflection` says how many FAPU equal a *full* expression for that facial
 * region — bigger regions (jaw via MNS) travel farther than subtle ones
 * (eyelids via IRISD, brow knit via ES) before they read as maxed out.
 *
 * These are documented **v1 estimates**, not measured from a specific rig. A
 * real deployment calibrates them against its avatar's FDP and passes its own
 * table to `fapFrameToArkit`; this is the work the `normalizeFapu` hook was
 * staged for. See `docs/fap-arkit-mapping.md`.
 */
export const DEFAULT_FAPU: FapuTable = {
  MNS: { magnitude: 1, refDeflection: 1.0 }, // mouth-nose separation (jaw/lip vertical)
  MW: { magnitude: 1, refDeflection: 0.8 }, // mouth width (corner stretch/shift)
  ENS: { magnitude: 1, refDeflection: 0.6 }, // eye-nose separation (brow/cheek raise)
  ES: { magnitude: 1, refDeflection: 0.6 }, // eye separation (brow knit, cheek puff)
  IRISD: { magnitude: 1, refDeflection: 0.5 }, // iris diameter (eyelids)
  AU: { magnitude: 1, refDeflection: 1.0 }, // angular unit (10^-5 rad)
};
