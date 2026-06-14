/**
 * Browser client for the TTS backend.
 *
 * Returns decoded-ready audio bytes + word timing, or `null` when TTS is
 * unavailable (no key -> 503, server down, or network error) so the realizer
 * can fall back to silent visemes. Keys never reach the browser.
 */

import { TTS_ENDPOINT } from '../config';

export interface TtsResult {
  audio: ArrayBuffer;
  words: string[];
  wtimes: number[];
  wdurations: number[];
  durationMs: number;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export async function synthesizeSpeech(text: string): Promise<TtsResult | null> {
  try {
    const resp = await fetch(TTS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!resp.ok) return null; // 503 (no key), 502 (synthesis failed), etc.
    const data = (await resp.json()) as {
      audioBase64: string;
      words: string[];
      wtimes: number[];
      wdurations: number[];
      durationMs: number;
    };
    return {
      audio: base64ToArrayBuffer(data.audioBase64),
      words: data.words,
      wtimes: data.wtimes,
      wdurations: data.wdurations,
      durationMs: data.durationMs,
    };
  } catch {
    return null;
  }
}
