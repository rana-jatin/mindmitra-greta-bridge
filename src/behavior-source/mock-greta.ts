/**
 * Mock Greta behavior source: emits canned BML so the demo runs standalone
 * with no Java/Greta install. Stands in for a real Greta engine publishing BML
 * (see greta-adapter.ts for the real wire protocol).
 */

import type { BehaviorSource } from './greta-adapter';
import greetingBml from '../../data/bml-samples/greeting.xml?raw';
import empathicBml from '../../data/bml-samples/empathic-listen.xml?raw';
import backchannelBml from '../../data/bml-samples/backchannel.xml?raw';

export interface BmlSample {
  id: string;
  label: string;
  description: string;
  bml: string;
}

export const SAMPLES: BmlSample[] = [
  {
    id: 'greeting',
    label: 'Greeting',
    description: 'Look at the user, raised brows, warm smile, a welcoming nod, and a short hello.',
    bml: greetingBml,
  },
  {
    id: 'empathic-listen',
    label: 'Empathic listening',
    description: 'The companion case: hold gaze on the user, a soft smile, and slow periodic nods.',
    bml: empathicBml,
  },
  {
    id: 'backchannel',
    label: 'Backchannel',
    description: 'A brief "I\'m with you": a quick double nod and a light acknowledging smile.',
    bml: backchannelBml,
  },
];

export function getSample(id: string): BmlSample | undefined {
  return SAMPLES.find((s) => s.id === id);
}

/**
 * A {@link BehaviorSource} that replays the canned samples. `emit(id)` simulates
 * Greta pushing a BML message; the realizer (the registered handler) plays it.
 */
export class MockGretaSource implements BehaviorSource {
  private handler: ((bml: string) => void) | null = null;

  connect(): void {
    /* nothing to connect — canned source */
  }

  onBml(handler: (bml: string) => void): void {
    this.handler = handler;
  }

  disconnect(): void {
    this.handler = null;
  }

  /** Emit a named canned sample. Returns false if the id is unknown. */
  emit(id: string): boolean {
    const sample = getSample(id);
    if (!sample || !this.handler) return false;
    this.handler(sample.bml);
    return true;
  }

  /** Emit an arbitrary BML string (e.g. from the demo's paste box). */
  emitRaw(bml: string): void {
    this.handler?.(bml);
  }
}
