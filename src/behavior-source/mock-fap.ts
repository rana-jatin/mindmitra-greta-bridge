/**
 * Mock FAP source: replays a canned MPEG-4 FAP frame stream so the FAP path
 * runs standalone with no Java/Greta install. Stands in for a real Greta engine
 * publishing a per-frame FAP track on the bus (see greta-adapter.ts for the real
 * wire protocol, and fap-stream-player.ts for how the frames drive the avatar).
 *
 * Mirrors {@link MockGretaSource}: the canned `.fap` file is parsed once at load
 * and `emit(id)` pushes its frames to the registered FAP handler.
 */

import type { BehaviorSource } from './greta-adapter';
import { parseFapFrames, type FapFrame } from '../bridge/fap-frame';
import smileFap from '../../data/fap-samples/smile.fap?raw';

export interface FapSample {
  id: string;
  label: string;
  description: string;
  /** Frames per second the track was authored at (frame index -> time). */
  fps: number;
  frames: FapFrame[];
}

export const FAP_SAMPLES: FapSample[] = [
  {
    id: 'fap-smile',
    label: 'FAP smile (stream)',
    description:
      "A low-level MPEG-4 FAP frame stream — a smile onset (lip corners, cheeks, brows) of the kind Greta emits per frame, realized directly without BML.",
    fps: 12,
    frames: parseFapFrames(smileFap),
  },
];

export function getFapSample(id: string): FapSample | undefined {
  return FAP_SAMPLES.find((s) => s.id === id);
}

/**
 * A {@link BehaviorSource} that replays the canned FAP stream. It produces no
 * BML, only FAP frames; `emit(id)` simulates Greta pushing a FAP frame batch.
 */
export class MockFapSource implements BehaviorSource {
  private handler: ((frames: FapFrame[]) => void) | null = null;

  connect(): void {
    /* nothing to connect — canned source */
  }

  onBml(): void {
    /* this source emits FAP frames only — no BML */
  }

  onFap(handler: (frames: FapFrame[]) => void): void {
    this.handler = handler;
  }

  disconnect(): void {
    this.handler = null;
  }

  /** Emit a named canned FAP track. Returns false if the id is unknown. */
  emit(id: string): boolean {
    const sample = getFapSample(id);
    if (!sample || !this.handler) return false;
    this.handler(sample.frames);
    return true;
  }
}
