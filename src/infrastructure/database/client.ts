import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { serverEnv } from '@/config/env';

/**
 * One Prisma client per process (reused across hot reloads in development).
 * Prisma 7 uses the `pg` driver adapter; no query engine binary is shipped.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** Pool connection attempts fail (and release their socket) after this many ms instead of hanging. */
export const CONNECTION_TIMEOUT_MS = 5000;

export function createPrismaClient(connectionString: string = serverEnv().DATABASE_URL): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, connectionTimeoutMillis: CONNECTION_TIMEOUT_MS }),
  });
}

export function db(): PrismaClient {
  globalForPrisma.prisma ??= createPrismaClient();
  return globalForPrisma.prisma;
}

export type TransactionClient = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Run `work` in one READ COMMITTED transaction. Modules receive the transaction client so that
 * cross-module writes allowed by ADR-0002 (audit, outbox) join the same transaction.
 */
export function inTransaction<T>(work: (tx: TransactionClient) => Promise<T>, client: PrismaClient = db()): Promise<T> {
  return client.$transaction(work, { isolationLevel: 'ReadCommitted' });
}
