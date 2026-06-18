import { describe, it, expect } from 'vitest';
import { parseFapFrames, FAP_COUNT } from '../src/bridge/fap-frame';

/** Build a 68-token mask line with the given (1-based) FAP ids set. */
function maskLine(...setIds: number[]): string {
  const m = new Array(FAP_COUNT).fill(0);
  for (const id of setIds) m[id - 1] = 1;
  return m.join(' ');
}

describe('parseFapFrames', () => {
  it('parses a header + one frame into sparse FAP values', () => {
    const text = `2.1 face 25 1\n${maskLine(3, 12)}\n0 512 900`;
    const frames = parseFapFrames(text);
    expect(frames).toHaveLength(1);
    expect(frames[0].frameNumber).toBe(0);
    expect(frames[0].values.get(3)).toBe(512);
    expect(frames[0].values.get(12)).toBe(900);
    expect(frames[0].values.size).toBe(2);
  });

  it('drops zero-valued FAPs so frames stay sparse', () => {
    const text = `2.1 face 25 1\n${maskLine(3, 12)}\n5 0 700`;
    const [frame] = parseFapFrames(text);
    expect(frame.values.has(3)).toBe(false); // value was 0
    expect(frame.values.get(12)).toBe(700);
  });

  it('works without a header (first line is already a mask)', () => {
    const text = `${maskLine(3)}\n1 256`;
    const frames = parseFapFrames(text);
    expect(frames).toHaveLength(1);
    expect(frames[0].frameNumber).toBe(1);
    expect(frames[0].values.get(3)).toBe(256);
  });

  it('keeps FAP ids it does not model (the mapper drops them later)', () => {
    const text = `2.1 face 25 1\n${maskLine(1)}\n0 600`; // FAP 1 = group-1 viseme
    const [frame] = parseFapFrames(text);
    expect(frame.values.get(1)).toBe(600);
  });

  it('parses multiple frames in order', () => {
    const text =
      `2.1 face 25 2\n` +
      `${maskLine(12, 13)}\n0 100 100\n` +
      `${maskLine(12, 13)}\n3 400 400`;
    const frames = parseFapFrames(text);
    expect(frames.map((f) => f.frameNumber)).toEqual([0, 3]);
    expect(frames[1].values.get(12)).toBe(400);
  });

  it('skips a malformed line and resynchronizes on the next mask', () => {
    const text = `2.1 face 25 1\ngarbage line\n${maskLine(6, 7)}\n2 400 400`;
    const frames = parseFapFrames(text);
    expect(frames).toHaveLength(1);
    expect(frames[0].values.get(6)).toBe(400);
    expect(frames[0].values.get(7)).toBe(400);
  });

  it('tolerates a value line shorter than the mask', () => {
    const text = `2.1 face 25 1\n${maskLine(3, 6, 12)}\n0 100 200`;
    const [frame] = parseFapFrames(text);
    expect(frame.values.get(3)).toBe(100);
    expect(frame.values.get(6)).toBe(200);
    expect(frame.values.has(12)).toBe(false); // no value supplied
  });

  it('returns [] for empty or whitespace-only input', () => {
    expect(parseFapFrames('')).toEqual([]);
    expect(parseFapFrames('   \n\n  ')).toEqual([]);
  });
});
