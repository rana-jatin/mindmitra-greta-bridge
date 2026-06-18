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
  // TalkingHead dynamically imports sibling files (lipsync-en.mjs etc.) via
  // relative paths. Pre-bundling moves it to .vite/deps/ and breaks those
  // imports; excluding it lets Vite serve it from its real node_modules path
  // so the relative resolution works correctly.
  optimizeDeps: {
    exclude: ['@met4citizen/talkinghead'],
  },
  build: {
    target: 'es2022',
    // three.js + TalkingHead are a large, unavoidable vendor bundle for a 3D
    // avatar app; raise the limit so the expected size isn't flagged as a warn.
    chunkSizeWarningLimit: 1200,
  },
});
