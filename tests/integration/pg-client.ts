import { Client } from 'pg';

/** Connection deadline for test-infrastructure clients (setup, fixtures). */
export const TEST_CONNECT_TIMEOUT_MS = 10_000;

/**
 * Open a pg client with a bounded connection attempt. On failure the client is ended so no socket
 * is left behind, and the error is rethrown.
 */
export async function openTestClient(connectionString: string, timeoutMs = TEST_CONNECT_TIMEOUT_MS): Promise<Client> {
  const client = new Client({ connectionString, connectionTimeoutMillis: timeoutMs });
  try {
    await client.connect();
    return client;
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
}
