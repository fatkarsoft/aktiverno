// Bundles the worker (src/worker/index.ts) and the platform-admin bootstrap CLI (src/cli/create-platform-admin.ts) into
// self-contained dist/*.mjs files (ADR-0006, TD-033, ADR-0012). Dependencies are
// bundled too: Next.js inlines some packages into its server chunks, so the standalone node_modules is not a complete set.
// Path aliases (@/…) are resolved from tsconfig.json.
import { build } from 'esbuild';

await build({
  entryPoints: {
    worker: 'src/worker/index.ts',
    'create-platform-admin': 'src/cli/create-platform-admin.ts',
    'seed-dev': 'src/cli/seed-dev.ts', // development only; not copied into the image
    'seed-demo': 'src/cli/seed-demo.ts', // development only: sample bookings for every screen state
  },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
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
