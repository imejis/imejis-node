import { defineConfig } from 'tsup';

// The published package has no runtime dependencies.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  target: 'node18',
  platform: 'neutral',
  clean: true,
  sourcemap: true,
});
