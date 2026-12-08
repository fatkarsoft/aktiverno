import { connect } from 'node:net';

/**
 * Minimal Redis liveness probe over RESP (AUTH + PING) using only `node:net`.
 * A full Redis client is added when Redis is actually used (rate limiting, Sprint 2) — YAGNI.
 * `rediss://` (TLS) is reported as unsupported by this probe.
 */
export type RedisPingResult = 'up' | 'down' | 'unsupported';

const command = (...args: string[]) =>
  `*${args.length}\r\n` + args.map((arg) => `$${Buffer.byteLength(arg)}\r\n${arg}\r\n`).join('');

export function pingRedis(redisUrl: string, timeoutMs = 1000): Promise<RedisPingResult> {
  const url = new URL(redisUrl);
  if (url.protocol !== 'redis:') return Promise.resolve('unsupported');

  const password = decodeURIComponent(url.password);
  const username = decodeURIComponent(url.username);
  const commands = [
    ...(password ? [username ? command('AUTH', username, password) : command('AUTH', password)] : []),
    command('PING'),
  ];

  return new Promise((resolve) => {
    let buffer = '';
    let settled = false;
    const socket = connect({ host: url.hostname, port: Number(url.port || 6379) });
    // Wall-clock bound: settles even if the peer stalls or the socket timeout no longer applies.
    const deadline = setTimeout(() => finish('down'), timeoutMs);
    const finish = (result: RedisPingResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      socket.destroy();
      resolve(result);
    };
    socket.on('error', () => finish('down'));
    // A peer that closes the connection without replying PONG is down (no 'error' event is emitted).
    socket.on('end', () => finish('down'));
    socket.on('close', () => finish('down'));
    socket.on('connect', () => socket.write(commands.join('')));
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (/(^|\r\n)-/.test(buffer)) return finish('down'); // RESP error reply (e.g. failed AUTH)
      if (buffer.includes('+PONG\r\n')) finish('up');
    });
  });
}
