/**
 * Module boundary rules (docs/ARCHITECTURE.md §3, AGENTS.md §4). Run: pnpm depcruise
 * - modules may import another module only via its contracts/ (or index.ts)
 * - domain/ stays framework-independent
 * - no circular dependencies
 */
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies are not allowed.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'module-internals-are-private',
      severity: 'error',
      comment: 'Import another module only through its contracts/ folder or index.ts.',
      from: { path: '^src/modules/([^/]+)/' },
      to: {
        path: '^src/modules/([^/]+)/(?!contracts/|index\\.ts$)',
        pathNot: '^src/modules/$1/',
      },
    },
    {
      name: 'outside-code-uses-module-contracts',
      severity: 'error',
      comment: 'App routes, infrastructure and shared code use modules only via contracts/ or index.ts.',
      from: { pathNot: '^src/modules/' },
      to: { path: '^src/modules/[^/]+/(?!contracts/|index\\.ts$)' },
    },
    {
      name: 'domain-is-framework-independent',
      severity: 'error',
      comment: 'domain/ must not depend on Next.js, React, Prisma, pg, infrastructure or app code.',
      from: { path: '^src/modules/[^/]+/domain/' },
      to: {
        path: [
          '^src/app/',
          '^src/infrastructure/',
          '^src/generated/',
          '^src/modules/[^/]+/(application|infrastructure)/',
          'node_modules/(next|react|react-dom|@prisma|pg|pino)/',
        ],
      },
    },
    {
      name: 'shared-kernel-is-standalone',
      severity: 'error',
      comment: 'src/shared must not depend on modules, infrastructure or app code.',
      from: { path: '^src/shared/' },
      to: { path: '^src/(modules|infrastructure|app|generated)/' },
    },
    {
      name: 'no-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true, pathNot: '^@/generated/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^src/generated/|\\.test\\.ts$)' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default'] },
  },
};
