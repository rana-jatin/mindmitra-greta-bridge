import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseBml, BmlParseError } from '../src/bridge/bml-parser';
import type { FaceBehavior, GazeBehavior, HeadBehavior, SpeechBehavior } from '../src/bridge/types';

function sample(name: string): string {
  // Vitest runs with cwd at the project root.
  return readFileSync(resolve(process.cwd(), 'data/bml-samples', name), 'utf-8');
}

describe('parseBml — greeting sample', () => {
  const block = parseBml(sample('greeting.xml'));

  it('reads the block id and all behaviors', () => {
    expect(block.id).toBe('greeting');
    expect(block.behaviors.map((b) => b.id)).toEqual(['gaze1', 'brows', 'smile', 'nod1', 'sp1']);
  });

  it('parses the gaze target', () => {
    const gaze = block.behaviors.find((b) => b.id === 'gaze1') as GazeBehavior;
    expect(gaze.kind).toBe('gaze');
    expect(gaze.target).toBe('user');
    expect(gaze.sync.start).toBe('0');
    expect(gaze.sync.end).toBe('4.0');
  });

  it('parses FACS face units with per-AU amounts', () => {
    const smile = block.behaviors.find((b) => b.id === 'smile') as FaceBehavior;
    expect(smile.scheme).toBe('facs');
    expect(smile.units).toEqual([
      { code: 6, amount: 0.65 },
      { code: 12, amount: 0.8 },
    ]);
  });

  it('applies a single amount to all AUs', () => {
    const brows = block.behaviors.find((b) => b.id === 'brows') as FaceBehavior;
    expect(brows.units).toEqual([
      { code: 1, amount: 0.5 },
      { code: 2, amount: 0.5 },
    ]);
  });

  it('captures raw relative sync references for later resolution', () => {
    const nod = block.behaviors.find((b) => b.id === 'nod1') as HeadBehavior;
    expect(nod.motion).toBe('nod');
    expect(nod.repeats).toBe(1);
    expect(nod.amount).toBe(0.5);
    expect(nod.sync.start).toBe('gaze1:start+0.3');
    expect(nod.sync.end).toBe('gaze1:start+1.6');
  });

  it('parses speech text', () => {
    const sp = block.behaviors.find((b) => b.id === 'sp1') as SpeechBehavior;
    expect(sp.kind).toBe('speech');
    expect(sp.text).toBe("Hi! It's good to see you.");
  });
});

describe('parseBml — empathic-listen sample', () => {
  const block = parseBml(sample('empathic-listen.xml'));

  it('has the expected behaviors', () => {
    expect(block.behaviors.map((b) => b.kind)).toEqual(['gaze', 'face', 'head', 'head', 'head']);
  });

  it('parses the soft-smile per-AU amounts', () => {
    const smile = block.behaviors.find((b) => b.id === 'soft_smile') as FaceBehavior;
    expect(smile.units).toEqual([
      { code: 6, amount: 0.3 },
      { code: 12, amount: 0.35 },
    ]);
  });

  it('keeps the behavior-relative nod reference raw', () => {
    const nod3 = block.behaviors.find((b) => b.id === 'nod3') as HeadBehavior;
    expect(nod3.sync.start).toBe('nod2:end+1.0');
    expect(nod3.sync.end).toBe('nod2:end+2.5');
  });
});

describe('parseBml — Greta-style FAP variant', () => {
  it('parses type="faceFap" with the fap attribute', () => {
    const block = parseBml(`
      <bml id="t">
        <face id="f1" type="faceFap" fap="3,31,32" amount="0.4" start="0" end="2"/>
      </bml>`);
    const face = block.behaviors[0] as FaceBehavior;
    expect(face.scheme).toBe('fap');
    expect(face.units).toEqual([
      { code: 3, amount: 0.4 },
      { code: 31, amount: 0.4 },
      { code: 32, amount: 0.4 },
    ]);
  });

  it('reads an optional side attribute onto units', () => {
    const block = parseBml(`<bml><face type="faceFacs" au="46" amount="1" side="left"/></bml>`);
    const face = block.behaviors[0] as FaceBehavior;
    expect(face.units).toEqual([{ code: 46, amount: 1, side: 'left' }]);
  });
});

describe('parseBml — robustness', () => {
  it('ignores unsupported behavior elements', () => {
    const block = parseBml(`
      <bml id="t">
        <gaze id="g" target="user"/>
        <posture id="p" lexeme="LEAN"/>
        <gesture id="ges" lexeme="BEAT"/>
      </bml>`);
    expect(block.behaviors.map((b) => b.id)).toEqual(['g']);
  });

  it('auto-generates ids when missing', () => {
    const block = parseBml(`<bml><head type="nod"/><head type="shake"/></bml>`);
    expect(block.behaviors.map((b) => b.id)).toEqual(['head1', 'head2']);
  });

  it('falls back to safe defaults for unknown enum values', () => {
    const block = parseBml(`<bml><gaze target="sideways"/><head type="wobble"/></bml>`);
    expect((block.behaviors[0] as GazeBehavior).target).toBe('user');
    expect((block.behaviors[1] as HeadBehavior).motion).toBe('nod');
  });

  it('throws BmlParseError on malformed XML', () => {
    expect(() => parseBml('<bml><gaze></bml>')).toThrow(BmlParseError);
  });

  it('throws when there is no <bml> root', () => {
    expect(() => parseBml('<root><gaze/></root>')).toThrow(BmlParseError);
  });
});
