/**
 * Minimal TTS backend for the demo.
 *
 * POST /api/tts { text }  -> { audioBase64, mime, words, wtimes, wdurations, durationMs }
 * GET  /api/health        -> { ok, tts: 'azure' | 'disabled' }
 *
 * Keys live only here (server-side); the browser talks to /api/tts via the Vite
 * dev proxy. With no Azure key the /api/tts route returns 503 and the client
 * falls back to silent visemes — the demo still runs fully.
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { isConfigured, synthesize } from './tts/azure';

const app = express();
app.use(cors());
app.use(express.json({ limit: '64kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, tts: isConfigured() ? 'azure' : 'disabled' });
});

app.post('/api/tts', async (req, res) => {
  const text = String(req.body?.text ?? '').trim();
  if (!text) {
    res.status(400).json({ error: 'text is required' });
    return;
  }
  if (!isConfigured()) {
    res.status(503).json({ error: 'TTS not configured — set AZURE_SPEECH_KEY (see .env.example)' });
    return;
  }
  try {
    const clip = await synthesize(text);
    res.json(clip);
  } catch (err) {
    console.error('[tts] synthesis failed:', err);
    res.status(502).json({ error: 'TTS synthesis failed' });
  }
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  const mode = isConfigured() ? 'Azure TTS enabled' : 'no Azure key — silent fallback';
  console.log(`[tts] server listening on http://localhost:${port} (${mode})`);
});
