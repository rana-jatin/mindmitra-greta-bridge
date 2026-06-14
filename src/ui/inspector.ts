/**
 * Inspector panel: makes the bridge transparent.
 *
 * Renders the resolved timeline (each behavior -> start/end ms -> resulting
 * blendshape deltas) and a live read-out of the blendshape/headRotate values
 * applied each frame, so you can see exactly how BML becomes avatar motion.
 */

import { isArkitBlendshape } from '../bridge/arkit';
import { faceUnitsToArkit } from '../bridge/fap-to-arkit';
import type { ResolvedTimeline } from '../bridge/bml-scheduler';
import type { FaceBehavior, GazeBehavior, HeadBehavior, SpeechBehavior } from '../bridge/types';
import type { FrameSnapshot } from '../bridge/realizer';

function el(tag: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function describeBehavior(rb: ResolvedTimeline['behaviors'][number]): { meta: string; detail: HTMLElement } {
  const detail = el('div', 'insp-detail');
  switch (rb.kind) {
    case 'face': {
      const f = rb.behavior as FaceBehavior;
      const pose = faceUnitsToArkit(f.scheme, f.units);
      const entries = Object.entries(pose).sort((a, b) => b[1]! - a[1]!);
      for (const [name, value] of entries) {
        detail.appendChild(barRow(name, value ?? 0, true));
      }
      return { meta: `${f.scheme.toUpperCase()} · ${f.units.map((u) => u.code).join(',')}`, detail };
    }
    case 'head': {
      const h = rb.behavior as HeadBehavior;
      detail.appendChild(el('div', 'insp-line', `${h.motion} ×${h.repeats}, amount ${h.amount}`));
      return { meta: 'head', detail };
    }
    case 'gaze': {
      const g = rb.behavior as GazeBehavior;
      detail.appendChild(el('div', 'insp-line', `target: ${g.target}`));
      return { meta: 'gaze', detail };
    }
    case 'speech': {
      const s = rb.behavior as SpeechBehavior;
      detail.appendChild(el('div', 'insp-line', `“${s.text}”`));
      return { meta: 'speech', detail };
    }
  }
}

function barRow(name: string, value: number, isInfluence: boolean): HTMLElement {
  const row = el('div', 'insp-bar');
  row.appendChild(el('span', 'insp-bar-label', name));
  if (isInfluence) {
    const track = el('span', 'insp-bar-track');
    const fill = el('span', 'insp-bar-fill');
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
    track.appendChild(fill);
    row.appendChild(track);
  }
  row.appendChild(el('span', 'insp-bar-value', value.toFixed(2)));
  return row;
}

export class Inspector {
  constructor(
    private timelineEl: HTMLElement,
    private liveEl: HTMLElement,
  ) {}

  clear(): void {
    this.timelineEl.replaceChildren();
    this.liveEl.replaceChildren();
  }

  showTimeline(tl: ResolvedTimeline): void {
    this.timelineEl.replaceChildren();
    const head = el('div', 'insp-section-title', `Timeline · ${tl.blockId} · ${tl.durationMs} ms`);
    this.timelineEl.appendChild(head);

    for (const rb of [...tl.behaviors].sort((a, b) => a.startMs - b.startMs)) {
      const card = el('div', 'insp-card');
      const top = el('div', 'insp-card-top');
      top.appendChild(el('span', `insp-kind insp-kind-${rb.kind}`, rb.kind));
      top.appendChild(el('span', 'insp-id', rb.id));
      top.appendChild(el('span', 'insp-time', `${rb.startMs}–${rb.endMs} ms`));
      card.appendChild(top);

      const { meta, detail } = describeBehavior(rb);
      card.appendChild(el('div', 'insp-meta', meta));
      card.appendChild(detail);
      this.timelineEl.appendChild(card);
    }
  }

  showFrame(snap: FrameSnapshot): void {
    this.liveEl.replaceChildren();
    this.liveEl.appendChild(
      el('div', 'insp-section-title', `Live · ${snap.elapsedMs} ms${snap.speaking ? ' · speaking' : ''}`),
    );
    this.liveEl.appendChild(el('div', 'insp-meta', `active: ${snap.activeIds.join(', ') || '—'}`));

    const entries = Object.entries(snap.deltas).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    if (entries.length === 0) {
      this.liveEl.appendChild(el('div', 'insp-line insp-muted', 'no active blendshapes'));
      return;
    }
    for (const [name, value] of entries) {
      this.liveEl.appendChild(barRow(name, value, isArkitBlendshape(name)));
    }
  }
}
