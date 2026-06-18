/**
 * MPEG-4 FAP frame model + parser.
 *
 * Greta's Behavior Realizer emits two things on its bus: BML messages (handled
 * by the BML parser/scheduler/realizer) and a continuous **MPEG-4 FAP frame
 * stream** — a per-frame vector of low-level Facial Animation Parameters where
 * Greta's fine-grained facial dynamics actually live. This module decodes that
 * stream into typed frames; `fapFrameToArkit` (fap-to-arkit.ts) then maps each
 * frame onto ARKit blendshapes and `FapStreamPlayer` (fap-stream-player.ts)
 * drives the avatar with them.
 *
 * ── Assumed wire format ─────────────────────────────────────────────────────
 * The canonical MPEG-4 `.fap` ASCII layout, which Greta's FAP file I/O uses:
 *
 *     <version> <model-name> <fps> <frame-count>      header (one line)
 *     <m1 m2 … m68>                                    mask: 68 ints (0/1/2)
 *     <frame-number> <v…>                              one value per set mask bit
 *     <m1 m2 … m68>                                    mask for the next frame
 *     <frame-number> <v…>
 *     …
 *
 * The mask's bit `k` (1-based) selects FAP `k`; the value line lists the raw
 * values (integer multiples of FAPU/1024) for the set bits, in FAP-id order,
 * after a leading frame number. The parser is deliberately tolerant: it skips
 * blank/`#` lines and any malformed line rather than throwing, mirroring the
 * graceful-degradation stance in the BML path. If your Greta build serializes
 * FAP frames differently (e.g. an XML envelope), unwrap to this ASCII form in
 * the adapter's `extractFap` — the same way the BML topic name is a documented
 * placeholder you confirm against your deployment.
 */

/** One decoded FAP frame: a frame index and the raw value of each *active* FAP. */
export interface FapFrame {
  /** Frame index from the stream; with a known fps this gives the frame's time. */
  frameNumber: number;
  /** Sparse map of FAP id (1..68) -> raw value in FAPU/1024 units. Zeros dropped. */
  values: Map<number, number>;
}

/** Number of FAPs in an MPEG-4 mask line (FAP ids 1..68). */
export const FAP_COUNT = 68;

/** Split a line into the finite numbers it contains (whitespace-separated). */
function tokenizeNumbers(line: string): number[] {
  return line
    .split(/\s+/)
    .map((t) => Number(t))
    .filter((n) => Number.isFinite(n));
}

/** A mask line is exactly 68 tokens, each 0, 1, or 2 (set / set-interpolated). */
function isMaskLine(line: string): boolean {
  const nums = tokenizeNumbers(line);
  return nums.length === FAP_COUNT && nums.every((n) => n === 0 || n === 1 || n === 2);
}

/**
 * Parse a `.fap` ASCII document into frames. Unknown FAPs are kept as-is (the
 * mapper drops the ones it doesn't model); zero-valued FAPs are dropped so each
 * frame stays sparse. Returns `[]` for empty input.
 */
export function parseFapFrames(text: string): FapFrame[] {
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
  if (lines.length === 0) return [];

  // An optional header line (`<version> <name> <fps> <count>`) is anything that
  // is not itself a 68-bit mask; skip it so the first pair starts on a mask.
  let i = isMaskLine(lines[0]) ? 0 : 1;

  const frames: FapFrame[] = [];
  while (i + 1 < lines.length) {
    const mask = tokenizeNumbers(lines[i]);
    if (mask.length !== FAP_COUNT) {
      i += 1; // not a mask — skip and try to resync on the next line
      continue;
    }
    const valueTokens = tokenizeNumbers(lines[i + 1]);
    if (valueTokens.length < 1) {
      i += 2;
      continue;
    }
    const frameNumber = valueTokens[0];
    const values = new Map<number, number>();
    let v = 1; // values follow the leading frame number
    for (let f = 0; f < FAP_COUNT; f++) {
      if (!mask[f]) continue;
      if (v >= valueTokens.length) break; // value line shorter than the mask
      const raw = valueTokens[v++];
      if (raw !== 0) values.set(f + 1, raw); // FAP ids are 1-based; keep it sparse
    }
    frames.push({ frameNumber, values });
    i += 2;
  }
  return frames;
}
