/**
 * Behavior-source contract + a STUB adapter for a real Greta connection.
 *
 * A `BehaviorSource` is anything that produces BML strings for the bridge to
 * realize. `MockGretaSource` (mock-greta.ts) emits canned BML; this file
 * documents how a real Greta engine would plug in, without implementing it.
 *
 * ── The real-Greta wire protocol (documented; not implemented) ──────────────
 * Greta (github.com/isir/greta) is a Java 8 engine. Its modules communicate
 * over a message bus — by default Apache ActiveMQ (JMS). The Behavior Planner /
 * Behavior Realizer modules publish BML (and MPEG-4 FAP/BAP) messages on bus
 * topics. A browser cannot speak JMS directly, so the integration path is:
 *
 *     Greta (Java)  --BML/FAP-->  ActiveMQ topic
 *                                     │
 *                          ActiveMQ↔WebSocket bridge
 *                          (e.g. ActiveMQ's STOMP-over-WebSocket connector,
 *                           or a tiny Node proxy subscribing via JMS/STOMP)
 *                                     │
 *                                WebSocket  --BML strings-->  this adapter
 *
 * The adapter would open a WebSocket to that bridge, subscribe to the BML
 * topic (Greta's "Realizer" output), and call `onBml(handler)` with each
 * `<bml>…</bml>` payload. We deliberately keep ONLY facial-expression and
 * listener behavior in scope; full-body BAP gesture frames would be ignored.
 *
 * NOTE: we connect to Greta purely over this wire protocol. No Greta source is
 * vendored or linked, which is why this repo can be MIT while Greta is GPL-3.
 */

/** A source of BML behavior for the realizer. */
export interface BehaviorSource {
  /** Connect / initialize. */
  connect(): Promise<void> | void;
  /** Register a handler called with each incoming BML string. */
  onBml(handler: (bml: string) => void): void;
  /** Disconnect / clean up. */
  disconnect(): void;
}

export interface GretaAdapterOptions {
  /** URL of the ActiveMQ↔WebSocket bridge that relays Greta's BML output. */
  url: string;
  /** Bus topic carrying Greta's BML/Realizer messages. */
  topic?: string;
}

/**
 * STUB. Connecting a real Greta engine is intentionally left as a TODO; the
 * demo runs entirely off {@link MockGretaSource}. See the protocol notes above.
 */
export class GretaWebSocketAdapter implements BehaviorSource {
  constructor(private readonly opts: GretaAdapterOptions) {}

  connect(): Promise<void> {
    // TODO: open a WebSocket to this.opts.url, subscribe to the BML topic
    // (default e.g. "greta.Realizer.BML"), parse incoming frames, and forward
    // each <bml> payload to the handler registered via onBml(). See
    // ARCHITECTURE.md for the contract.
    return Promise.reject(
      new Error(
        `GretaWebSocketAdapter is a stub (would connect to ${this.opts.url}). ` +
          'Wire it to an ActiveMQ↔WebSocket bridge — see greta-adapter.ts / ARCHITECTURE.md.',
      ),
    );
  }

  onBml(handler: (bml: string) => void): void {
    // TODO: retain and invoke this on each incoming BML frame from Greta.
    void handler;
  }

  disconnect(): void {
    /* TODO: close the WebSocket. */
  }
}
