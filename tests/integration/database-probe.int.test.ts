import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { probeDatabase } from '@/infrastructure/database/probe';
import { checkReadiness } from '@/infrastructure/health/health';
import { openTestClient } from './pg-client';

/**
 * TCP proxy in front of the real test database. While `stallQueries` is on, the proxy still lets the
 * connection and authentication through, but once the client sends a simple query ('Q' message) it
 * stops forwarding the server's replies — a database or proxy that hangs after authentication.
 */
function stallingProxy(target: URL) {
  const state = { stallQueries: false, clientSockets: new Set<Socket>() };
  const server: Server = createServer((client) => {
    state.clientSockets.add(client);
    client.on('close', () => state.clientSockets.delete(client));
    let stalled = false;
    const upstream = connect(Number(target.port || 5432), target.hostname);
    client.on('data', (chunk) => {
      if (state.stallQueries && chunk[0] === 0x51 /* 'Q' */) stalled = true;
      upstream.write(chunk);
    });
    upstream.on('data', (chunk) => {
      if (!stalled) client.write(chunk);
    });
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
    client.on('error', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
  });
  return { server, state };
}

describe('probeDatabase', () => {
  const target = new URL(inject('databaseUrl'));
  const { server, state } = stallingProxy(target);
  let proxiedUrl: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = new URL(target);
    url.hostname = '127.0.0.1';
    url.port = String((server.address() as AddressInfo).port);
    proxiedUrl = url.toString();
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('succeeds against a healthy database', async () => {
    expect(await probeDatabase(proxiedUrl, 2000)).toBe(true);
  });

  it('times out on a query stalled after authentication and releases every connection', async () => {
    state.stallQueries = true;
    const started = Date.now();
    // More concurrent probes than a typical pool size: none may hang or linger.
    const results = await Promise.all(
      Array.from({ length: 12 }, () => checkReadiness({ database: () => probeDatabase(proxiedUrl, 300) }, 1000)),
    );
    expect(Date.now() - started).toBeLessThan(1500);
    for (const report of results) expect(report.status).toBe('not_ready');

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(state.clientSockets.size).toBe(0);

    state.stallQueries = false;
    expect(await probeDatabase(proxiedUrl, 2000)).toBe(true);
  });
});

describe('openTestClient', () => {
  it('fails within its deadline against a server that never answers the handshake, leaving no socket', async () => {
    const sockets = new Set<Socket>();
    const silent = createServer((socket) => {
      socket.resume();
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;
    const started = Date.now();
    await expect(openTestClient(`postgresql://u:p@127.0.0.1:${port}/db_test`, 300)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(1500);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sockets.size).toBe(0);
    await new Promise<void>((resolve) => silent.close(() => resolve()));
  });

  it('connects to the real test database', async () => {
    const client = await openTestClient(inject('databaseUrl'));
    expect((await client.query('SELECT 1 AS ok')).rows).toEqual([{ ok: 1 }]);
    await client.end();
  });
});
