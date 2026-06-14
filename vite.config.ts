import { defineConfig } from 'vite';

// Client-only Vite app. The /api proxy forwards to the local Node TTS server
// (server/index.ts) so the browser never holds Azure credentials. When the
// server is down or has no key, the client falls back to silent visemes.
export default defineConfig({
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    // three.js + TalkingHead are a large, unavoidable vendor bundle for a 3D
    // avatar app; raise the limit so the expected size isn't flagged as a warn.
    chunkSizeWarningLimit: 1200,
  },
});
