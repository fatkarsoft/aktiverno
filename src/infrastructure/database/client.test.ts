import { createServer, type AddressInfo, type Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { checkReadiness } from '@/infrastructure/health/health';
import { CONNECTION_TIMEOUT_MS, createPrismaClient } from './client';

/**
 * A "PostgreSQL" that accepts TCP connections but never speaks the protocol (e.g. a hung server or a
 * silently dropping proxy). Readiness must still answer, and the pool must not accumulate sockets.
 */
describe('database readiness against an unresponsive server', () => {
  it('reports not_ready within the probe bound and releases connections', async () => {
    const open = new Set<Socket>();
    const server = createServer((socket) => {
      socket.resume(); // consume the startup message so the peer's FIN is observed
      open.add(socket);
      socket.on('close', () => open.delete(socket));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const client = createPrismaClient(`postgresql://user:pw@127.0.0.1:${port}/db`);

    try {
      const probe = async () => {
        await client.$queryRaw`SELECT 1`;
        return true;
      };
      const started = Date.now();
      const reports = await Promise.all([
        checkReadiness({ database: probe }, 300),
        checkReadiness({ database: probe }, 300),
      ]);
      expect(Date.now() - started).toBeLessThan(2000);
      for (const report of reports) expect(report.status).toBe('not_ready');

      // The pool's connection timeout closes the abandoned attempts.
      await new Promise((resolve) => setTimeout(resolve, CONNECTION_TIMEOUT_MS + 1000));
      expect(open.size).toBe(0);
    } finally {
      await client.$disconnect().catch(() => {});
      for (const socket of open) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  }, 20_000);
});
