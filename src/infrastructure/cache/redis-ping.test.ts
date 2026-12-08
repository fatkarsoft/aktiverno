import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { pingRedis } from './redis-ping';

const servers: Server[] = [];
afterEach(() => servers.splice(0).forEach((server) => server.close()));

/** Fake RESP server: replies to each received command with the given replies, in order. */
async function fakeRedis(replies: string[]): Promise<{ port: number; received: string[] }> {
  const received: string[] = [];
  const server = createServer((socket) => {
    socket.on('data', (chunk) => {
      received.push(chunk.toString());
      socket.write(replies.join(''));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as AddressInfo).port, received };
}

describe('pingRedis', () => {
  it('reports up on PONG', async () => {
    const { port } = await fakeRedis(['+PONG\r\n']);
    expect(await pingRedis(`redis://127.0.0.1:${port}`)).toBe('up');
  });

  it('authenticates before PING when a password is set', async () => {
    const { port, received } = await fakeRedis(['+OK\r\n', '+PONG\r\n']);
    expect(await pingRedis(`redis://default:s3cret@127.0.0.1:${port}`)).toBe('up');
    expect(received.join('')).toContain('AUTH');
  });

  it('reports down on an error reply', async () => {
    const { port } = await fakeRedis(['-WRONGPASS invalid username-password pair\r\n']);
    expect(await pingRedis(`redis://:bad@127.0.0.1:${port}`)).toBe('down');
  });

  it('reports down when nothing listens', async () => {
    const { port } = await fakeRedis([]);
    servers.splice(0).forEach((server) => server.close());
    expect(await pingRedis(`redis://127.0.0.1:${port}`, 300)).toBe('down');
  });

  it('reports down promptly when the peer closes without replying', async () => {
    const server = createServer((socket) => socket.on('data', () => socket.end()));
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const started = Date.now();
    expect(await pingRedis(`redis://127.0.0.1:${(server.address() as AddressInfo).port}`, 5000)).toBe('down');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('reports down within the deadline when the peer never replies', async () => {
    const server = createServer(() => {});
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const started = Date.now();
    expect(await pingRedis(`redis://127.0.0.1:${(server.address() as AddressInfo).port}`, 200)).toBe('down');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('reports TLS URLs as unsupported', async () => {
    expect(await pingRedis('rediss://example.com:6380')).toBe('unsupported');
  });
});
