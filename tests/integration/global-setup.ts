import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createClient } from 'redis';
import { openTestClient } from './pg-client';
import type { TestProject } from 'vitest/node';

/**
 * Integration tests run against a real PostgreSQL server (docs/TESTING_STRATEGY.md §2).
 *
 * TEST_DATABASE_URL (from `.env` or the CI environment) points at a dedicated test database.
 * Its name must end in `_test`; it is dropped and recreated for every run, then all migrations in
 * prisma/migrations are applied in order. The URL is passed to tests via `inject`.
 */

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
    redisUrl: string;
  }
}

export default async function setup(project: TestProject) {
  // Same env files as Next.js and Prisma; already-set variables (e.g. in CI) win.
  for (const file of ['.env.local', '.env']) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error('TEST_DATABASE_URL is not set (see .env.example).');
  const url = new URL(databaseUrl);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!/^[a-z0-9_]+_test$/.test(database)) {
    throw new Error(`Refusing to reset "${database}": the test database name must match /^[a-z0-9_]+_test$/.`);
  }

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  // Bounded connection attempts: a server that accepts TCP but never answers fails setup instead of hanging.
  const admin = await openTestClient(adminUrl.toString());
  try {
    // The name is validated above; identifiers cannot be bound as parameters.
    await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${database}"`);
  } finally {
    await admin.end();
  }

  const client = await openTestClient(databaseUrl);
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

  // Redis for rate-limit tests: required, and only `akt:test:*` keys are removed (never FLUSHDB).
  const redisUrl = process.env.TEST_REDIS_URL;
  if (!redisUrl) throw new Error('TEST_REDIS_URL is not set (see .env.example).');
  const redis = createClient({ url: redisUrl, socket: { connectTimeout: 5000, reconnectStrategy: false } });
  await redis.connect();
  try {
    for await (const keys of redis.scanIterator({ MATCH: 'akt:test:*', COUNT: 500 })) {
      if (keys.length > 0) await redis.del(keys);
    }
  } finally {
    await redis.quit();
  }

  project.provide('databaseUrl', databaseUrl);
  project.provide('redisUrl', redisUrl);
}
