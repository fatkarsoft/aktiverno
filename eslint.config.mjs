import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypeScript from 'eslint-config-next/typescript';

const config = [
  ...nextCoreWebVitals,
  ...nextTypeScript,
  {
    ignores: [
      '.next/**',
      'dist/**',
      'node_modules/**',
      'src/generated/**',
      'coverage/**',
      'next-env.d.ts',
      'mobile/**',
    ],
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // AGENTS.md §4: raw SQL only through parameterized tagged templates.
      'no-restricted-properties': [
        'error',
        { property: '$queryRawUnsafe', message: 'Use $queryRaw with a tagged template (parameterized SQL).' },
        { property: '$executeRawUnsafe', message: 'Use $executeRaw with a tagged template (parameterized SQL).' },
      ],
    },
  },
];

export default config;
