import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';

/**
 * Integration tests run against a real PostgreSQL server (docs/TESTING_STRATEGY.md §2).
 *
 * TEST_DATABASE_URL points at a dedicated test database (default: the local Docker Compose server,
 * database `aktiverno_test`). Its name must end in `_test`; it is dropped and recreated for every run,
 * then all migrations in prisma/migrations are applied in order. The URL is passed to tests via `inject`.
 */
const DEFAULT_URL = 'postgresql://aktiverno:aktiverno@127.0.0.1:5432/aktiverno_test';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  // Same env files as Next.js and Prisma; already-set variables (e.g. in CI) win.
  for (const file of ['.env.local', '.env']) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
  const databaseUrl = process.env.TEST_DATABASE_URL ?? DEFAULT_URL;
  const url = new URL(databaseUrl);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!/^[a-z0-9_]+_test$/.test(database)) {
    throw new Error(`Refusing to reset "${database}": the test database name must match /^[a-z0-9_]+_test$/.`);
  }

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    // The name is validated above; identifiers cannot be bound as parameters.
    await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${database}"`);
  } finally {
    await admin.end();
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
    const migrations = (await readdir(migrationsDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const name of migrations) {
      await client.query(await readFile(join(migrationsDir, name, 'migration.sql'), 'utf8'));
    }
  } finally {
    await client.end();
  }

  project.provide('databaseUrl', databaseUrl);
}
