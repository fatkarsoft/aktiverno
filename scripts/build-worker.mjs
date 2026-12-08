// Bundles the worker (src/worker/index.ts) into dist/worker.mjs (ADR-0006). npm packages stay external: the image ships
// them in node_modules. Path aliases (@/…) are resolved from tsconfig.json.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/worker/index.ts'],
  outfile: 'dist/worker.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  sourcemap: true,
  logLevel: 'warning',
});
