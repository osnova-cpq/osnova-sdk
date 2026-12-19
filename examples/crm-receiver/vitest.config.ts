import { defineConfig } from 'vitest/config';

// Plain Node: the receiver uses only Web APIs (fetch, crypto.subtle), and the tests inject a mocked fetch and an in-memory KV.
export default defineConfig({ test: { include: ['test/**/*.test.ts'] } });
