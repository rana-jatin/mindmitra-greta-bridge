import { describe, it, expect, vi, afterEach } from 'vitest';
import { FapStreamPlayer } from '../src/bridge/fap-stream-player';
import type { FapFrame } from '../src/bridge/fap-frame';
import type { TalkingHeadDriver } from '../src/avatar/talkinghead-driver';

/**
 * Minimal fake of the TalkingHead driver: it captures the per-frame callback and
 * records every committed pose, and `tick()` invokes the callback as the render
 * loop would. Time is controlled by mocking `performance.now`.
 */
class FakeDriver {
  cb: ((dt: number) => void) | null = null;
  committed: Record<string, number>[] = [];
  setFrameCallback(fn: ((dt: number) => void) | null): void {
    this.cb = fn;
  }
  commitFrame(rec: Record<string, number>): void {
    this.committed.push({ ...rec });
  }
  clearAll(): void {
    this.commitFrame({});
  }
  tick(): void {
    this.cb?.(16);
  }
}

function frame(frameNumber: number, values: Record<number, number>): FapFrame {
  return {
    frameNumber,
    values: new Map(Object.entries(values).map(([k, v]) => [Number(k), v])),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('FapStreamPlayer', () => {
  it('holds the latest frame whose time has passed (advances in order)', () => {
    const driver = new FakeDriver();
    let t = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => t);

    const player = new FapStreamPlayer(driver as unknown as TalkingHeadDriver);
    // fps 1000 => frame index == ms. Frame 0: smile; frame 10: jaw + smile.
    void player.play([frame(0, { 12: 1024 }), frame(10, { 3: 1024, 12: 1024 })], { fps: 1000 });
    driver.committed.length = 0; // drop the initial clearAll() commit from play()

    t = 2; // before frame 10 -> still holding frame 0
    driver.tick();
    expect(driver.committed.at(-1)).toEqual({ mouthSmileLeft: 1 });

    t = 10; // frame 10 is now due
    driver.tick();
    const last = driver.committed.at(-1)!;
    expect(last.mouthSmileLeft).toBe(1);
    expect(last.jawOpen).toBe(1);
  });

  it('strips lower-face morphs while speech is playing', () => {
    const driver = new FakeDriver();
    let t = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => t);

    const player = new FapStreamPlayer(driver as unknown as TalkingHeadDriver);
    void player.play([frame(0, { 3: 1024, 12: 1024 })], { fps: 1000, isSpeaking: () => true });
    driver.committed.length = 0;

    t = 1;
    driver.tick();
    const pose = driver.committed.at(-1)!;
    expect(pose.mouthSmileLeft).toBe(1); // upper-face kept
    expect(pose.jawOpen).toBeUndefined(); // lower-face stripped (visemes own the mouth)
  });
});
