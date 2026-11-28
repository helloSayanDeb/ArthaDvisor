import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const e2eConfig = defineConfig({
  root: repoRoot,
  test: {
    environment: 'node',
    globals: false,
    include: ['tests/e2e/**/*.e2e.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
  resolve: {
    alias: {
      '@': path.resolve(repoRoot, 'src'),
      '~types': path.resolve(repoRoot, 'src/types'),
      '~components': path.resolve(repoRoot, 'src/components'),
      '~features': path.resolve(repoRoot, 'src/features'),
    },
  },
});

export default e2eConfig;
