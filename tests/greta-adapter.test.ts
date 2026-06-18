import { describe, it, expect } from 'vitest';
import { extractBml, extractFap, GretaWebSocketAdapter } from '../src/behavior-source/greta-adapter';
import { FAP_COUNT } from '../src/bridge/fap-frame';

describe('extractBml', () => {
  it('returns a clean <bml>…</bml> payload unchanged', () => {
    const bml = '<bml id="a"><head id="h" type="nod"/></bml>';
    expect(extractBml(bml)).toBe(bml);
  });

  it('strips an XML declaration / leading content before the root', () => {
    const body = '<?xml version="1.0" encoding="UTF-8"?>\n<bml xmlns="..."><gaze id="g" target="user"/></bml>';
    expect(extractBml(body)).toBe('<bml xmlns="..."><gaze id="g" target="user"/></bml>');
  });

  it('unwraps BML nested in an enclosing envelope', () => {
    const body = '<message type="behavior"><bml id="b"><face id="f" type="faceFacs" au="6"/></bml></message>';
    expect(extractBml(body)).toBe('<bml id="b"><face id="f" type="faceFacs" au="6"/></bml>');
  });

  it('trims trailing content after the closing tag', () => {
    expect(extractBml('<bml id="c"/></bml>\n\n  ')).toBe('<bml id="c"/></bml>');
  });

  it('drops non-BML frames (MPEG-4 FAP/BAP/audio) -> null', () => {
    expect(extractBml('<fap><frame n="0">...</frame></fap>')).toBeNull();
    expect(extractBml('<bap>...</bap>')).toBeNull();
  });

  it('returns null for empty or unterminated input', () => {
    expect(extractBml('')).toBeNull();
    expect(extractBml('<bml id="x">')).toBeNull(); // no closing tag
  });
});

describe('extractFap', () => {
  it('passes a raw FAP ASCII payload through', () => {
    const fap = '2.1 face 25 1\n0 0 1\n0 512';
    expect(extractFap(fap)).toBe(fap);
  });

  it('rejects a BML frame on the FAP topic', () => {
    expect(extractFap('<bml id="x"><head id="h" type="nod"/></bml>')).toBeNull();
  });

  it('returns null for empty input', () => {
    expect(extractFap('')).toBeNull();
    expect(extractFap('   \n ')).toBeNull();
  });
});

/** Build a 68-token mask line with the given (1-based) FAP ids set. */
function maskLine(...setIds: number[]): string {
  const m = new Array(FAP_COUNT).fill(0);
  for (const id of setIds) m[id - 1] = 1;
  return m.join(' ');
}

/**
 * Minimal fake of a STOMP IStompSocket so the adapter can be driven without a
 * broker. It opens on the next tick (after @stomp/stompjs assigns its handlers),
 * answers CONNECT with CONNECTED, records each SUBSCRIBE's destination→id, and
 * can push MESSAGE frames to a chosen destination via `message(body, dest?)`.
 */
class FakeStompSocket {
  url = 'ws://fake';
  binaryType = 'arraybuffer';
  readyState = 0; // CONNECTING
  onopen: ((ev?: unknown) => unknown) | null = null;
  onclose: ((ev?: unknown) => unknown) | null = null;
  onerror: ((ev: unknown) => unknown) | null = null;
  onmessage: ((ev: { data: string }) => unknown) | null = null;
  /** destination -> subscription id, in subscribe order. */
  private subs = new Map<string, string>();

  constructor() {
    setTimeout(() => {
      this.readyState = 1; // OPEN
      this.onopen?.();
    }, 0);
  }

  send(data: string): void {
    const { command, headers } = parseFrame(data);
    if (command === 'CONNECT' || command === 'STOMP') {
      this.deliver('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0');
    } else if (command === 'SUBSCRIBE') {
      if (headers['destination'] && headers['id']) {
        this.subs.set(headers['destination'], headers['id']);
      }
    }
  }

  /**
   * Push a MESSAGE frame carrying `body` on a destination (default: the first
   * subscription, i.e. the BML topic).
   */
  message(body: string, destination?: string): void {
    const subId = destination ? this.subs.get(destination) : [...this.subs.values()][0];
    this.deliver(
      `MESSAGE\nsubscription:${subId ?? 'sub-0'}\nmessage-id:1\n` +
        `destination:${destination ?? '/topic/test'}\ncontent-type:text/plain\n\n${body}\0`,
    );
  }

  close(): void {
    this.readyState = 3; // CLOSED
    this.onclose?.();
  }

  private deliver(frame: string): void {
    setTimeout(() => this.onmessage?.({ data: frame }), 0);
  }
}

function parseFrame(data: string): { command: string; headers: Record<string, string> } {
  const lines = data.replace(/\0$/, '').split('\n');
  const headers: Record<string, string> = {};
  for (let i = 1; i < lines.length && lines[i] !== ''; i++) {
    const idx = lines[i].indexOf(':');
    if (idx > 0) headers[lines[i].slice(0, idx)] = lines[i].slice(idx + 1);
  }
  return { command: lines[0], headers };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('GretaWebSocketAdapter', () => {
  it('subscribes and forwards extracted BML to the onBml handler', async () => {
    const socket = new FakeStompSocket();
    const adapter = new GretaWebSocketAdapter({
      url: 'ws://fake',
      topic: 'test',
      webSocketFactory: () => socket,
    });
    const received: string[] = [];
    adapter.onBml((bml) => received.push(bml));

    await adapter.connect();

    socket.message('<bml id="x"><head id="h" type="nod"/></bml>');
    await tick();
    expect(received).toEqual(['<bml id="x"><head id="h" type="nod"/></bml>']);

    // A non-BML frame (e.g. FAP) is dropped, not forwarded.
    socket.message('<fap><frame n="0"/></fap>');
    await tick();
    expect(received).toHaveLength(1);

    adapter.disconnect();
  });

  it('parses the FAP topic and forwards frames to the onFap handler', async () => {
    const socket = new FakeStompSocket();
    const adapter = new GretaWebSocketAdapter({
      url: 'ws://fake',
      topic: 'bml-topic',
      fapTopic: 'fap-topic',
      webSocketFactory: () => socket,
    });
    const bml: string[] = [];
    const fapBatches: number[][] = [];
    adapter.onBml((b) => bml.push(b));
    adapter.onFap((frames) => fapBatches.push(frames.map((f) => f.frameNumber)));

    await adapter.connect();

    // A FAP frame batch on the FAP topic -> parsed and forwarded.
    const fap = `2.1 face 25 1\n${maskLine(3, 12)}\n7 256 900`;
    socket.message(fap, '/topic/fap-topic');
    await tick();
    expect(fapBatches).toEqual([[7]]);

    // No cross-topic bleed: a BML frame on the FAP topic yields no FAP frames…
    socket.message('<bml id="z"/></bml>', '/topic/fap-topic');
    await tick();
    expect(fapBatches).toHaveLength(1);

    // …and a FAP frame on the BML topic yields no BML.
    socket.message(fap, '/topic/bml-topic');
    await tick();
    expect(bml).toHaveLength(0);

    adapter.disconnect();
  });
});
