import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Each file boots its own in-memory Postgres (PGlite) and runs migrations, which is
    // CPU-heavy; running too many at once makes every one of them slow.
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
