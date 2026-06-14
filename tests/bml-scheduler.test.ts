import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseBml } from '../src/bridge/bml-parser';
import { scheduleBml, SchedulerError } from '../src/bridge/bml-scheduler';

function schedule(xml: string, opts = {}) {
  return scheduleBml(parseBml(xml), opts);
}
function sampleXml(name: string): string {
  return readFileSync(resolve(process.cwd(), 'data/bml-samples', name), 'utf-8');
}
function find(tl: ReturnType<typeof scheduleBml>, id: string) {
  const b = tl.behaviors.find((x) => x.id === id);
  if (!b) throw new Error(`no behavior ${id}`);
  return b;
}

describe('scheduleBml — empathic-listen sample', () => {
  const tl = scheduleBml(parseBml(sampleXml('empathic-listen.xml')));

  it('resolves numeric sync points to absolute ms', () => {
    expect(find(tl, 'gaze1').startMs).toBe(0);
    expect(find(tl, 'gaze1').endMs).toBe(8000);
    expect(find(tl, 'soft_smile').sync.start).toBe(500);
    expect(find(tl, 'soft_smile').sync.ready).toBe(1500);
    expect(find(tl, 'soft_smile').sync.relax).toBe(6500);
    expect(find(tl, 'soft_smile').sync.end).toBe(8000);
  });

  it('keeps explicitly-pinned intermediate points (nod1 stroke)', () => {
    expect(find(tl, 'nod1').sync.stroke).toBe(2000);
  });

  it('resolves a behavior-relative reference (nod3 = nod2:end + 1.0 / + 2.5)', () => {
    expect(find(tl, 'nod2').endMs).toBe(5500);
    expect(find(tl, 'nod3').startMs).toBe(6500);
    expect(find(tl, 'nod3').endMs).toBe(8000);
  });

  it('reports the total timeline duration', () => {
    expect(tl.durationMs).toBe(8000);
  });
});

describe('scheduleBml — greeting sample', () => {
  const tl = scheduleBml(parseBml(sampleXml('greeting.xml')));

  it('resolves start/end refs relative to gaze (gaze1:start + offset)', () => {
    expect(find(tl, 'nod1').startMs).toBe(300);
    expect(find(tl, 'nod1').endMs).toBe(1600);
  });
});

describe('scheduleBml — defaulting', () => {
  it('defaults a bare behavior to start=0 and a per-kind duration', () => {
    const tl = schedule(`<bml><face au="12"/></bml>`);
    const f = find(tl, 'face1');
    expect(f.startMs).toBe(0);
    expect(f.endMs).toBe(1500); // face default
    expect(f.sync.ready).toBe(Math.round(0.18 * 1500));
  });

  it('scales head duration by repeats', () => {
    const tl = schedule(`<bml><head type="nod" repeats="2"/></bml>`);
    expect(find(tl, 'head1').endMs).toBe(1400); // 700ms cycle * 2
  });

  it('estimates speech duration from word count when no timing injected', () => {
    const tl = schedule(`<bml><speech>one two three</speech></bml>`);
    expect(find(tl, 'speech1').endMs).toBe(400 + 3 * 320);
  });

  it('uses injected TTS speech duration over the estimate', () => {
    const tl = schedule(`<bml><speech id="sp">hi</speech></bml>`, {
      speechDurations: { sp: 5000 },
    });
    expect(find(tl, 'sp').endMs).toBe(5000);
  });

  it('enforces non-decreasing, non-negative ordering of sync points', () => {
    const tl = schedule(`<bml><face au="12" start="0" end="2"/></bml>`);
    const s = find(tl, 'face1').sync;
    const order = [s.start, s.ready, s.strokeStart, s.stroke, s.strokeEnd, s.relax, s.end];
    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThanOrEqual(order[i - 1]);
    }
  });
});

describe('scheduleBml — errors', () => {
  it('throws on a cyclic sync reference', () => {
    expect(() =>
      schedule(`<bml><head id="a" start="b:end"/><head id="b" start="a:end"/></bml>`),
    ).toThrow(SchedulerError);
  });

  it('throws on a reference to an unknown behavior', () => {
    expect(() => schedule(`<bml><head id="a" start="ghost:end"/></bml>`)).toThrow(SchedulerError);
  });

  it('throws on an unrecognized sync expression', () => {
    expect(() => schedule(`<bml><head start="soon"/></bml>`)).toThrow(SchedulerError);
  });
});
