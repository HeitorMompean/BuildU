import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Sources import `@hs/domain` through its package entry point, which resolves
  // to `dist/`. Tests run without a prior build (CI runs this package's suite on
  // its own), so they resolve the domain package to its sources instead.
  resolve: {
    alias: {
      '@hs/domain': fileURLToPath(new URL('../domain/src/index.ts', import.meta.url)),
    },
  },
  test: { include: ['src/**/*.test.ts', 'test/**/*.test.ts'] },
});
