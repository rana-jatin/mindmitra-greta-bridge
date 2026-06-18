/**
 * Behavior-source contract + the adapter for a real Greta connection.
 *
 * A `BehaviorSource` is anything that produces BML strings for the bridge to
 * realize. `MockGretaSource` (mock-greta.ts) emits canned BML; this file
 * connects to a real Greta engine over its BML wire protocol.
 *
 * ── The real-Greta wire protocol ────────────────────────────────────────────
 * Greta (github.com/isir/greta) is a Java 8 engine. Its modules communicate
 * over a message bus — by default Apache ActiveMQ (JMS). The Behavior Planner /
 * Behavior Realizer modules publish BML (and MPEG-4 FAP/BAP) messages on bus
 * topics. A browser cannot speak JMS directly, so the integration path is:
 *
 *     Greta (Java)  --BML/FAP-->  ActiveMQ topic
 *                                     │
 *                          ActiveMQ↔WebSocket bridge
 *                          (ActiveMQ's STOMP-over-WebSocket connector)
 *                                     │
 *                          WebSocket (STOMP)  --BML strings-->  this adapter
 *
 * The adapter opens a STOMP-over-WebSocket connection to that connector and
 * subscribes to TWO topics from Greta's Realizer:
 *   - the BML topic — each `<bml>…</bml>` payload goes to `onBml(handler)`;
 *   - the FAP topic — a decoded MPEG-4 FAP frame stream goes to `onFap(handler)`.
 * The FAP stream carries Greta's fine-grained per-frame facial dynamics; it is
 * parsed (fap-frame.ts) and realized by `FapStreamPlayer`. BAP/body frames and
 * audio remain out of scope (ARCHITECTURE §4).
 *
 * NOTE: we connect to Greta purely over this wire protocol. No Greta source is
 * vendored or linked, which is why this repo can be MIT while Greta is GPL-3.
 */

import { Client, type IMessage } from '@stomp/stompjs';
import { parseFapFrames, type FapFrame } from '../bridge/fap-frame';

/** A source of behavior (BML, and optionally FAP frames) for the realizer. */
export interface BehaviorSource {
  /** Connect / initialize. */
  connect(): Promise<void> | void;
  /** Register a handler called with each incoming BML string. */
  onBml(handler: (bml: string) => void): void;
  /** Optional: register a handler for each decoded MPEG-4 FAP frame batch. */
  onFap?(handler: (frames: FapFrame[]) => void): void;
  /** Disconnect / clean up. */
  disconnect(): void;
}

export interface GretaAdapterOptions {
  /** URL of the ActiveMQ↔WebSocket bridge that relays Greta's output. */
  url: string;
  /** Bus topic carrying Greta's BML/Realizer messages. */
  topic?: string;
  /** Bus topic carrying Greta's MPEG-4 FAP frame stream. */
  fapTopic?: string;
  /** Optional connection-lifecycle status callback (`connected`, `reconnecting…`, `error: …`). */
  onStatus?: (message: string) => void;
  /** Reject `connect()` if the first STOMP connection isn't established in this many ms. */
  connectTimeoutMs?: number;
  /**
   * Test seam: override how the underlying WebSocket is created. Production
   * leaves this unset and the STOMP client opens a real WebSocket to `url`.
   */
  webSocketFactory?: () => unknown;
}

const DEFAULT_TOPIC = 'greta.Realizer.BML';
const DEFAULT_FAP_TOPIC = 'greta.Realizer.FAP';
const DEFAULT_CONNECT_TIMEOUT_MS = 8000;
const CLOSE_TAG = '</bml>';

/**
 * Extract a `<bml>…</bml>` payload from a raw Greta bus frame, or `null` if the
 * frame carries no BML (e.g. MPEG-4 FAP/BAP/audio frames, which are out of scope
 * — see ARCHITECTURE.md §4). Tolerates an XML declaration, namespaces, and an
 * enclosing envelope by slicing from the first `<bml` to the last `</bml>`.
 */
export function extractBml(body: string): string | null {
  if (!body) return null;
  const open = body.indexOf('<bml');
  if (open < 0) return null;
  const close = body.lastIndexOf(CLOSE_TAG);
  if (close < open) return null;
  return body.slice(open, close + CLOSE_TAG.length);
}

/**
 * Return a raw FAP-frame payload from a bus frame, or `null` if it carries no
 * FAP data (e.g. a stray BML frame on the FAP topic). The canonical payload is
 * the MPEG-4 `.fap` ASCII text consumed by `parseFapFrames`; if a deployment
 * wraps FAP frames in an XML envelope, unwrap it here. BML frames are rejected
 * so the two topics never bleed into each other.
 */
export function extractFap(body: string): string | null {
  if (!body || !body.trim()) return null;
  if (body.includes('<bml')) return null; // a BML frame, not FAP
  return body;
}

/**
 * Connects to a real Greta engine via an ActiveMQ↔WebSocket (STOMP) bridge and
 * forwards each BML frame to the realizer. See the protocol notes above.
 */
export class GretaWebSocketAdapter implements BehaviorSource {
  private client: Client | null = null;
  private handler: ((bml: string) => void) | null = null;
  private fapHandler: ((frames: FapFrame[]) => void) | null = null;

  constructor(private readonly opts: GretaAdapterOptions) {}

  connect(): Promise<void> {
    const topic = this.opts.topic ?? DEFAULT_TOPIC;
    const fapTopic = this.opts.fapTopic ?? DEFAULT_FAP_TOPIC;
    const status = this.opts.onStatus ?? (() => {});
    const timeoutMs = this.opts.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (fn: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn();
      };

      // A totally unreachable broker would otherwise retry forever and never
      // settle this promise; time the first attempt out so the caller can fall
      // back to the mock source.
      const timer = setTimeout(() => {
        finish(() => {
          status('error: connection timed out');
          this.disconnect();
          reject(new Error(`Greta connect timed out after ${timeoutMs}ms (${this.opts.url})`));
        });
      }, timeoutMs);

      const client = new Client({
        brokerURL: this.opts.url,
        webSocketFactory: this.opts.webSocketFactory as (() => unknown) | undefined,
        reconnectDelay: 2000, // built-in backoff: auto-reconnect after a drop
        onConnect: () => {
          client.subscribe(`/topic/${topic}`, (msg: IMessage) => {
            const bml = extractBml(msg.body);
            if (bml) this.handler?.(bml);
          });
          client.subscribe(`/topic/${fapTopic}`, (msg: IMessage) => {
            const payload = extractFap(msg.body);
            if (!payload) return;
            const frames = parseFapFrames(payload);
            if (frames.length) this.fapHandler?.(frames);
          });
          status('connected');
          finish(resolve);
        },
        onStompError: (frame) => {
          const detail = frame.headers['message'] ?? 'STOMP protocol error';
          status(`error: ${detail}`);
          // Only fires pre-connect (finish is a no-op once settled): tear the
          // client down so the caller falls back to the mock cleanly.
          finish(() => {
            this.disconnect();
            reject(new Error(detail));
          });
        },
        onWebSocketClose: () => {
          // Once connected, activate() keeps retrying every reconnectDelay ms.
          if (settled) status('reconnecting…');
        },
      });
      this.client = client;
      client.activate();
    });
  }

  onBml(handler: (bml: string) => void): void {
    this.handler = handler;
  }

  onFap(handler: (frames: FapFrame[]) => void): void {
    this.fapHandler = handler;
  }

  disconnect(): void {
    void this.client?.deactivate();
    this.client = null;
    this.handler = null;
    this.fapHandler = null;
  }
}
