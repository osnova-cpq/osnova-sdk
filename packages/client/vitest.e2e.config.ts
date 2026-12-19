import { defineConfig } from 'vitest/config'

// Real-stack journey only (scripts/e2e.sh). The default config excludes tests/e2e so `npm test` never needs the stack.
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    exclude: ['**/node_modules/**'],
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 60_000,
  },
})
