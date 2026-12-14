import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Each file boots its own in-memory Postgres (PGlite) and runs migrations.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
