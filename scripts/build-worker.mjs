// Bundles the worker (src/worker/index.ts) into one self-contained dist/worker.mjs (ADR-0006, TD-033). Dependencies are
// bundled too: Next.js inlines some packages into its server chunks, so the standalone node_modules is not a complete set.
// Path aliases (@/…) are resolved from tsconfig.json.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/worker/index.ts'],
  outfile: 'dist/worker.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // Optional native/peer modules that are never used at runtime.
  external: ['pg-native', 'next', 'next/*', 'react', 'react-dom'],
  // CommonJS dependencies call require(); provide it in the ESM bundle.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  sourcemap: true,
  logLevel: 'warning',
});
