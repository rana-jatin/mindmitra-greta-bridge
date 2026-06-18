/// <reference types="vite/client" />

/**
 * Typed Vite-exposed env vars used by the demo. Only `VITE_`-prefixed vars are
 * available in the browser; these configure the optional live Greta connection
 * (see src/config.ts). Absent -> the demo falls back to the mock source.
 */
interface ImportMetaEnv {
  /** ActiveMQ↔WebSocket bridge URL (STOMP over WebSocket), e.g. ws://localhost:61614. */
  readonly VITE_GRETA_WS_URL?: string;
  /** Bus topic carrying Greta's Realizer BML output. */
  readonly VITE_GRETA_BML_TOPIC?: string;
  /** Bus topic carrying Greta's MPEG-4 FAP frame stream. */
  readonly VITE_GRETA_FAP_TOPIC?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
