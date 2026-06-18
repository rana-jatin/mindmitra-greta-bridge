import { describe, it, expect } from 'vitest';
import {
  facsToArkit,
  fapToArkit,
  mergeDeltas,
  faceUnitsToArkit,
  normalizeFapu,
  fapFrameToArkit,
} from '../src/bridge/fap-to-arkit';
import { DEFAULT_FAPU, type FapuTable } from '../src/bridge/fap-arkit-map';
import type { FapFrame } from '../src/bridge/fap-frame';
import type { ArkitDelta } from '../src/bridge/arkit';

/** Build a FapFrame from a plain { fapId: rawValue } record. */
function fapFrame(values: Record<number, number>): FapFrame {
  return {
    frameNumber: 0,
    values: new Map(Object.entries(values).map(([k, v]) => [Number(k), v])),
  };
}

/** Look up a blendshape value in a delta list (undefined if absent). */
function val(deltas: ArkitDelta[], name: string): number | undefined {
  return deltas.find((d) => d.name === name)?.value;
}

describe('facsToArkit', () => {
  it('maps AU12 (lip corner puller) to a symmetric smile', () => {
    const d = facsToArkit(12, 1.0);
    expect(val(d, 'mouthSmileLeft')).toBe(1.0);
    expect(val(d, 'mouthSmileRight')).toBe(1.0);
    // small Duchenne cheek co-activation
    expect(val(d, 'cheekSquintLeft')).toBeCloseTo(0.25, 5);
    expect(val(d, 'cheekSquintRight')).toBeCloseTo(0.25, 5);
  });

  it('scales linearly with amount', () => {
    const d = facsToArkit(12, 0.5);
    expect(val(d, 'mouthSmileLeft')).toBe(0.5);
    expect(val(d, 'cheekSquintLeft')).toBeCloseTo(0.125, 5);
  });

  it('maps AU26 (jaw drop) to jawOpen', () => {
    expect(val(facsToArkit(26, 1.0), 'jawOpen')).toBe(0.9);
  });

  it('maps AU6 (cheek raiser) with Duchenne lid squint', () => {
    const d = facsToArkit(6, 1.0);
    expect(val(d, 'cheekSquintLeft')).toBe(1.0);
    expect(val(d, 'eyeSquintLeft')).toBeCloseTo(0.35, 5);
  });

  it('clamps a single target to [0,1]', () => {
    // amount above 1 should never produce an influence above 1
    expect(val(facsToArkit(26, 5.0), 'jawOpen')).toBe(1.0);
  });

  it('returns [] for an unmodeled AU', () => {
    expect(facsToArkit(99, 1.0)).toEqual([]);
  });

  it('honors a side filter for a wink (AU46 left only)', () => {
    const d = facsToArkit(46, 1.0, 'left');
    expect(val(d, 'eyeBlinkLeft')).toBe(1.0);
    expect(val(d, 'eyeBlinkRight')).toBeUndefined();
  });
});

describe('fapToArkit', () => {
  it('maps FAP3 (open_jaw) to jawOpen', () => {
    expect(val(fapToArkit(3, 1.0), 'jawOpen')).toBe(1.0);
  });

  it('maps FAP12/FAP13 to the left/right smile halves', () => {
    expect(val(fapToArkit(12, 1.0), 'mouthSmileLeft')).toBe(1.0);
    expect(val(fapToArkit(13, 1.0), 'mouthSmileRight')).toBe(1.0);
  });

  it('treats FAP15 (shift_jaw) as bipolar: positive=right, negative=left', () => {
    const right = fapToArkit(15, 0.8);
    expect(val(right, 'jawRight')).toBeCloseTo(0.72, 5);
    expect(val(right, 'jawLeft')).toBeUndefined();

    const left = fapToArkit(15, -0.8);
    expect(val(left, 'jawLeft')).toBeCloseTo(0.72, 5);
    expect(val(left, 'jawRight')).toBeUndefined();
  });

  it('returns [] for a negative amount on a unipolar FAP', () => {
    expect(fapToArkit(3, -0.5)).toEqual([]);
  });

  it('returns [] for an unmodeled FAP', () => {
    expect(fapToArkit(999, 1.0)).toEqual([]);
  });
});

describe('mergeDeltas', () => {
  it('sums co-activated targets then clamps', () => {
    // AU6 contributes cheekSquint 1.0; AU12 contributes another 0.25 -> clamp 1.0
    const pose = mergeDeltas(facsToArkit(6, 1.0), facsToArkit(12, 1.0));
    expect(pose.cheekSquintLeft).toBe(1.0);
    expect(pose.mouthSmileLeft).toBe(1.0);
    expect(pose.eyeSquintLeft).toBeCloseTo(0.35, 5);
  });

  it('produces an empty pose from no deltas', () => {
    expect(mergeDeltas()).toEqual({});
  });
});

describe('faceUnitsToArkit', () => {
  it('merges a multi-unit FACS expression (genuine smile)', () => {
    const pose = faceUnitsToArkit('facs', [
      { code: 6, amount: 0.8 },
      { code: 12, amount: 1.0 },
    ]);
    expect(pose.mouthSmileLeft).toBe(1.0);
    // cheekSquint = 0.8*1.0 (AU6) + 1.0*0.25 (AU12) = 1.05 -> clamp 1.0
    expect(pose.cheekSquintLeft).toBe(1.0);
  });

  it('merges FAP units', () => {
    const pose = faceUnitsToArkit('fap', [
      { code: 3, amount: 0.5 },
      { code: 31, amount: 1.0 },
      { code: 32, amount: 1.0 },
    ]);
    expect(pose.jawOpen).toBe(0.5);
    // FAP31 + FAP32 each contribute 0.6 to browInnerUp -> 1.2 clamp 1.0
    expect(pose.browInnerUp).toBe(1.0);
  });
});

describe('normalizeFapu', () => {
  it('converts raw FAPU/1024 units to a displacement fraction', () => {
    // 1024 raw units at FAPU magnitude 1, refMax 1 -> 1.0
    expect(normalizeFapu(1024, 1, 1)).toBe(1.0);
    // half deflection
    expect(normalizeFapu(512, 1, 1)).toBe(0.5);
    // scaled by FAPU magnitude and reference max
    expect(normalizeFapu(1024, 2, 4)).toBe(0.5);
  });
});

describe('fapFrameToArkit', () => {
  it('maps a raw FAP frame to a merged ARKit pose using DEFAULT_FAPU', () => {
    // FAP3 (open_jaw, MNS refDeflection 1.0): 1024/1024 / 1.0 = 1.0 -> jawOpen 1.0
    const pose = fapFrameToArkit(fapFrame({ 3: 1024 }));
    expect(pose.jawOpen).toBe(1.0);
  });

  it('merges co-active FAPs (left + right smile halves)', () => {
    const pose = fapFrameToArkit(fapFrame({ 12: 1024, 13: 1024 }));
    expect(pose.mouthSmileLeft).toBe(1.0);
    expect(pose.mouthSmileRight).toBe(1.0);
  });

  it('honors a per-group FAPU calibration (non-default refDeflection)', () => {
    // Same raw value, but MNS now needs 2 FAPU for full deflection -> half intensity.
    const custom: FapuTable = { ...DEFAULT_FAPU, MNS: { magnitude: 1, refDeflection: 2.0 } };
    expect(fapFrameToArkit(fapFrame({ 3: 1024 }), custom).jawOpen).toBe(0.5);
  });

  it('applies the ENS group calibration to a cheek-lift FAP', () => {
    // FAP41 (lift_l_cheek, ENS refDeflection 0.6): 300/1024 / 0.6 * gain 0.9
    const pose = fapFrameToArkit(fapFrame({ 41: 300 }));
    expect(pose.cheekSquintLeft).toBeCloseTo(0.439, 3);
  });

  it('skips unmodeled / group-1 FAPs', () => {
    expect(fapFrameToArkit(fapFrame({ 1: 800, 999: 500 }))).toEqual({});
  });
});
