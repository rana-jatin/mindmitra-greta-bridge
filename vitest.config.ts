import { defineConfig } from 'vitest/config';

// jsdom gives the BML parser a real DOMParser in unit tests, so parser code has
// a single code path (native DOMParser) in both browser and test environments.
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
  },
});
