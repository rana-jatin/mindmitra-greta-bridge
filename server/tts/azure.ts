/**
 * Azure Speech -> {audio + word timing}.
 *
 * Synthesizes speech server-side and collects Azure's word-boundary events,
 * converting the 100-nanosecond ticks into millisecond `wtimes`/`wdurations`
 * (the same conversion MindMitra does in the browser). The browser feeds the
 * result to TalkingHead's `speakAudio`, whose lip-sync engine turns the words
 * into visemes anchored to the audio.
 *
 * Credentials are read lazily from the environment so import order / dotenv
 * timing never matters. With no key, `isConfigured()` is false and the route
 * returns 503 — the client then falls back to silent visemes.
 */

import * as sdk from 'microsoft-cognitiveservices-speech-sdk';

export interface TtsClip {
  /** Base64-encoded MP3 (24 kHz mono). */
  audioBase64: string;
  mime: string;
  words: string[];
  /** Word onset times in ms from the start of the audio. */
  wtimes: number[];
  /** Word durations in ms. */
  wdurations: number[];
  durationMs: number;
}

interface WordBoundary {
  text: string;
  /** 100-ns ticks from audio start. */
  audioOffset: number;
  /** 100-ns ticks. */
  duration: number;
}

const TICKS_PER_MS = 10000;

function key(): string {
  return (process.env.AZURE_SPEECH_KEY ?? '').trim();
}
function region(): string {
  return (process.env.AZURE_SPEECH_REGION ?? 'eastasia').trim();
}
function voice(): string {
  return (process.env.AZURE_TTS_VOICE ?? 'en-US-JennyNeural').trim();
}

/** True when an Azure key is present, i.e. real TTS is available. */
export function isConfigured(): boolean {
  return key().length > 0;
}

/** Rough fallback duration (ms) from word count. */
function estimateMs(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return 400 + words * 320;
}

/** Build word timing arrays from Azure boundaries, or distribute evenly. */
function buildTimings(
  wb: WordBoundary[],
  text: string,
  durationMs: number,
): { words: string[]; wtimes: number[]; wdurations: number[] } {
  if (wb.length === 0) {
    const words = text.split(/\s+/).filter(Boolean);
    const per = durationMs / Math.max(1, words.length);
    return {
      words,
      wtimes: words.map((_, i) => Math.round(i * per)),
      wdurations: words.map(() => Math.max(50, Math.round(per))),
    };
  }
  const words = wb.map((w) => w.text);
  const wtimes = wb.map((w) => Math.round(w.audioOffset / TICKS_PER_MS));
  const wdurations = wb.map((w, i) => {
    const next = i + 1 < wb.length ? wtimes[i + 1] : durationMs;
    const dur = w.duration > 0 ? w.duration / TICKS_PER_MS : next - wtimes[i];
    return Math.max(50, Math.round(dur));
  });
  return { words, wtimes, wdurations };
}

/** Synthesize `text` into audio + word timing. Rejects on Azure errors. */
export function synthesize(text: string): Promise<TtsClip> {
  return new Promise((resolve, reject) => {
    const speechConfig = sdk.SpeechConfig.fromSubscription(key(), region());
    speechConfig.speechSynthesisOutputFormat =
      sdk.SpeechSynthesisOutputFormat.Audio24Khz96KBitRateMonoMp3;
    speechConfig.speechSynthesisVoiceName = voice();

    // `null` AudioConfig = no speaker output; audio is returned in the result.
    const synth = new sdk.SpeechSynthesizer(speechConfig, null as unknown as sdk.AudioConfig);
    const boundaries: WordBoundary[] = [];

    synth.wordBoundary = (_s, e) => {
      const isWord = e.boundaryType === sdk.SpeechSynthesisBoundaryType.Word;
      if (isWord && e.text) {
        boundaries.push({ text: e.text, audioOffset: e.audioOffset, duration: e.duration });
      }
    };

    synth.speakTextAsync(
      text,
      (result) => {
        try {
          if (result.reason === sdk.ResultReason.Canceled) {
            const c = sdk.CancellationDetails.fromResult(result);
            throw new Error(`Azure synthesis canceled: ${c.errorDetails}`);
          }
          const audio = result.audioData;
          if (!audio || audio.byteLength === 0) {
            throw new Error('Azure synthesis returned empty audio');
          }
          const durationMs =
            Math.round((result.audioDuration ?? 0) / TICKS_PER_MS) || estimateMs(text);
          const { words, wtimes, wdurations } = buildTimings(boundaries, text, durationMs);
          resolve({
            audioBase64: Buffer.from(audio).toString('base64'),
            mime: 'audio/mpeg',
            words,
            wtimes,
            wdurations,
            durationMs,
          });
        } catch (err) {
          reject(err as Error);
        } finally {
          synth.close();
        }
      },
      (err) => {
        synth.close();
        reject(new Error(String(err)));
      },
    );
  });
}
