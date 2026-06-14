/**
 * BML XML -> behavior objects.
 *
 * Parses the supported BML subset (<bml>, <speech>, <face>, <gaze>, <head>)
 * into the typed `Behavior` objects in `types.ts`. Sync-point attributes are
 * captured *raw* (e.g. "gaze1:end+0.5"); the scheduler resolves them later.
 *
 * Uses the platform `DOMParser` — native in the browser, provided by jsdom in
 * Vitest — so there is a single parsing code path everywhere.
 */

import type {
  Behavior,
  BmlBlock,
  FaceBehavior,
  GazeBehavior,
  GazeTarget,
  HeadBehavior,
  HeadMotion,
  SpeechBehavior,
  SyncPoint,
  SyncRefs,
} from './types';
import type { FaceScheme, FaceUnit, Side } from './fap-to-arkit';

export class BmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BmlParseError';
  }
}

/** XML attribute spellings accepted for each sync point. */
const SYNC_ATTRS: Array<[SyncPoint, string[]]> = [
  ['start', ['start']],
  ['ready', ['ready']],
  ['strokeStart', ['stroke-start', 'strokeStart']],
  ['stroke', ['stroke']],
  ['strokeEnd', ['stroke-end', 'strokeEnd']],
  ['relax', ['relax']],
  ['end', ['end']],
];

const GAZE_TARGETS: ReadonlySet<string> = new Set<GazeTarget>(['user', 'away', 'up', 'down']);
const HEAD_MOTIONS: ReadonlySet<string> = new Set<HeadMotion>(['nod', 'shake', 'tilt']);

function readSync(el: Element): SyncRefs {
  const sync: SyncRefs = {};
  for (const [point, attrs] of SYNC_ATTRS) {
    for (const attr of attrs) {
      const raw = el.getAttribute(attr);
      if (raw != null && raw.trim() !== '') {
        sync[point] = raw.trim();
        break;
      }
    }
  }
  return sync;
}

/** Parse a comma-separated numeric list, dropping non-numeric entries. */
function parseNumList(raw: string | null): number[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
}

function parseFace(el: Element, id: string, sync: SyncRefs): FaceBehavior {
  const type = (el.getAttribute('type') ?? 'faceFacs').toLowerCase();
  const scheme: FaceScheme = type.includes('fap') ? 'fap' : 'facs';
  const codes = parseNumList(el.getAttribute(scheme === 'fap' ? 'fap' : 'au'));
  const amounts = parseNumList(el.getAttribute('amount'));
  const sideRaw = el.getAttribute('side')?.trim().toLowerCase();
  const side: Side | undefined =
    sideRaw === 'left' || sideRaw === 'right' || sideRaw === 'center' ? sideRaw : undefined;

  const units: FaceUnit[] = codes.map((code, i) => {
    // One amount applies to all codes; a list maps positionally (last value
    // fills any shortfall); missing/invalid defaults to full intensity.
    let amount: number;
    if (amounts.length === 0) amount = 1;
    else if (amounts.length === 1) amount = amounts[0];
    else amount = amounts[i] ?? amounts[amounts.length - 1];
    return side ? { code, amount, side } : { code, amount };
  });

  return { id, kind: 'face', sync, scheme, units };
}

function parseGaze(el: Element, id: string, sync: SyncRefs): GazeBehavior {
  const raw = (el.getAttribute('target') ?? 'user').toLowerCase();
  const target = (GAZE_TARGETS.has(raw) ? raw : 'user') as GazeTarget;
  return { id, kind: 'gaze', sync, target };
}

function parseHead(el: Element, id: string, sync: SyncRefs): HeadBehavior {
  const raw = (el.getAttribute('type') ?? el.getAttribute('lexeme') ?? 'nod').toLowerCase();
  const motion = (HEAD_MOTIONS.has(raw) ? raw : 'nod') as HeadMotion;
  const repeatsNum = Number(el.getAttribute('repeats'));
  const repeats = Number.isFinite(repeatsNum) && repeatsNum > 0 ? Math.floor(repeatsNum) : 1;
  const amountNum = Number(el.getAttribute('amount'));
  const amount = Number.isFinite(amountNum) ? amountNum : 0.5;
  return { id, kind: 'head', sync, motion, repeats, amount };
}

function parseSpeech(el: Element, id: string, sync: SyncRefs): SpeechBehavior {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  return { id, kind: 'speech', sync, text };
}

/** Parse a BML XML string into a `BmlBlock`. Throws `BmlParseError` on bad XML. */
export function parseBml(xml: string): BmlBlock {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');

  // DOMParser reports malformed XML as a <parsererror> node rather than throwing.
  const parserError = doc.getElementsByTagName('parsererror')[0];
  if (parserError) {
    throw new BmlParseError(`Invalid BML XML: ${parserError.textContent?.trim() ?? 'parse error'}`);
  }

  const root =
    doc.documentElement?.tagName.toLowerCase() === 'bml'
      ? doc.documentElement
      : doc.getElementsByTagName('bml')[0];
  if (!root) {
    throw new BmlParseError('No <bml> root element found.');
  }

  const blockId = root.getAttribute('id')?.trim() || 'bml';
  const behaviors: Behavior[] = [];
  const usedIds = new Set<string>();
  const autoCount: Record<string, number> = {};

  const ensureId = (el: Element, kind: string): string => {
    const given = el.getAttribute('id')?.trim();
    if (given && !usedIds.has(given)) {
      usedIds.add(given);
      return given;
    }
    // Auto-generate a stable, unique id when missing or duplicated.
    let id: string;
    do {
      autoCount[kind] = (autoCount[kind] ?? 0) + 1;
      id = `${kind}${autoCount[kind]}`;
    } while (usedIds.has(id));
    usedIds.add(id);
    return id;
  };

  for (const el of Array.from(root.children)) {
    const tag = el.tagName.toLowerCase();
    const sync = readSync(el);
    switch (tag) {
      case 'speech':
        behaviors.push(parseSpeech(el, ensureId(el, 'speech'), sync));
        break;
      case 'face':
        behaviors.push(parseFace(el, ensureId(el, 'face'), sync));
        break;
      case 'gaze':
        behaviors.push(parseGaze(el, ensureId(el, 'gaze'), sync));
        break;
      case 'head':
        behaviors.push(parseHead(el, ensureId(el, 'head'), sync));
        break;
      default:
        // Unknown/unsupported behavior element — ignore so the subset degrades
        // gracefully when fed richer BML.
        break;
    }
  }

  return { id: blockId, behaviors };
}
