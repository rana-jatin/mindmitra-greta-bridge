/**
 * Canonical ARKit-52 blendshape vocabulary + small value helpers.
 *
 * These are the 52 morph-target names Apple's ARKit face tracking defines and
 * that Ready Player Me / TalkingHead avatars expose (when exported with
 * `morphTargets=ARKit`). Every behavior in this bridge is ultimately expressed
 * as a set of values over these names, so this module is the shared vocabulary
 * for the FAP/FACS mapping, the realizer, and the TalkingHead driver.
 */

/** The 52 ARKit blendshape names, in Apple's canonical group order. */
export const ARKIT_BLENDSHAPES = [
  // Eyes (14)
  'eyeBlinkLeft',
  'eyeLookDownLeft',
  'eyeLookInLeft',
  'eyeLookOutLeft',
  'eyeLookUpLeft',
  'eyeSquintLeft',
  'eyeWideLeft',
  'eyeBlinkRight',
  'eyeLookDownRight',
  'eyeLookInRight',
  'eyeLookOutRight',
  'eyeLookUpRight',
  'eyeSquintRight',
  'eyeWideRight',
  // Jaw (4)
  'jawForward',
  'jawLeft',
  'jawRight',
  'jawOpen',
  // Mouth (23)
  'mouthClose',
  'mouthFunnel',
  'mouthPucker',
  'mouthLeft',
  'mouthRight',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthFrownLeft',
  'mouthFrownRight',
  'mouthDimpleLeft',
  'mouthDimpleRight',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthRollLower',
  'mouthRollUpper',
  'mouthShrugLower',
  'mouthShrugUpper',
  'mouthPressLeft',
  'mouthPressRight',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight',
  // Brows (5)
  'browDownLeft',
  'browDownRight',
  'browInnerUp',
  'browOuterUpLeft',
  'browOuterUpRight',
  // Cheeks (3)
  'cheekPuff',
  'cheekSquintLeft',
  'cheekSquintRight',
  // Nose (2)
  'noseSneerLeft',
  'noseSneerRight',
  // Tongue (1)
  'tongueOut',
] as const;

/** A single ARKit blendshape name (compile-time checked against the 52). */
export type ArkitBlendshape = (typeof ARKIT_BLENDSHAPES)[number];

/** One blendshape and the influence value to drive it to, in [0, 1]. */
export interface ArkitDelta {
  name: ArkitBlendshape;
  value: number;
}

/** An accumulated set of blendshape influences (a face "pose"). */
export type ArkitMap = Partial<Record<ArkitBlendshape, number>>;

/**
 * Lower-face morphs owned by the lip-sync / viseme engine. While speech is
 * playing the realizer must NOT write these, so expression and visemes don't
 * fight over the mouth (the disentangled model from MindMitra's avatar bridge).
 */
export const LOWER_FACE_BLENDSHAPES: ReadonlySet<ArkitBlendshape> = new Set([
  'jawOpen',
  'jawForward',
  'jawLeft',
  'jawRight',
  'mouthClose',
  'mouthFunnel',
  'mouthPucker',
  'mouthLeft',
  'mouthRight',
  'mouthRollLower',
  'mouthRollUpper',
  'mouthShrugLower',
  'mouthShrugUpper',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight',
]);

const ARKIT_SET: ReadonlySet<string> = new Set(ARKIT_BLENDSHAPES);

/** Type guard: is `name` one of the 52 ARKit blendshapes? */
export function isArkitBlendshape(name: string): name is ArkitBlendshape {
  return ARKIT_SET.has(name);
}

/** Clamp a value into the [0, 1] ARKit influence range. */
export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
