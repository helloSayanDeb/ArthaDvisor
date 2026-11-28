import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const config = defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(rootDir, 'src'),
      '~types': path.resolve(rootDir, 'src/types'),
      '~components': path.resolve(rootDir, 'src/components'),
      '~features': path.resolve(rootDir, 'src/features'),
    },
  },
});

export default config;
