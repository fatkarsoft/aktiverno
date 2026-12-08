import { Socket } from 'node:net';
import { Client } from 'pg';

/**
 * Database readiness probe on a dedicated, short-lived connection — never the shared application pool,
 * so stalled probes cannot exhaust it. The probe owns its socket and destroys it on the deadline, which
 * also cancels a query stuck on an established connection (e.g. a proxy that stops answering).
 */
export const DATABASE_PROBE_TIMEOUT_MS = 2000;

export async function probeDatabase(connectionString: string, timeoutMs = DATABASE_PROBE_TIMEOUT_MS): Promise<boolean> {
  let socket: Socket | undefined;
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: timeoutMs,
    stream: () => (socket = new Socket()),
  });
  client.on('error', () => {}); // errors after the deadline are expected; the result is already decided
  const deadline = setTimeout(() => socket?.destroy(), timeoutMs);
  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(deadline);
    socket?.destroy();
  }
}
