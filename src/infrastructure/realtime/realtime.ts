import { PubbServer } from '@pubb/sdk/server';
import { serverEnv } from '@/config/env';

/**
 * Realtime "something changed — refetch" notifications over Pubb (ADR-0010). PostgreSQL stays authoritative: the worker
 * publishes from outbox events (at-least-once; the outbox event ID is the idempotency key), and clients refetch on an
 * event or reconnect, with polling as fallback. Payloads carry IDs only — never guest data, prices or capacity numbers.
 */
export type RealtimeData = Record<string, string | number | null>;

export interface RealtimePublisher {
  readonly enabled: boolean;
  publish(channels: readonly string[], event: string, data: RealtimeData, idempotencyKey: string): Promise<void>;
}

export const channels = {
  /** Booking changes of one organization (its members only). */
  organization: (organizationId: string) => `private-org-${organizationId}`,
  /** A provider's availability changes (its staff and every agency, ADR-0012). */
  availability: (providerId: string) => `private-availability-${providerId}`,
};

const noop: RealtimePublisher = { enabled: false, async publish() {} };

type PubbConfig = { appId: string; secret: string; apiHost: string };

/** Pubb HTTP publish API (202 = accepted, not delivered). The SDK's trigger has no idempotency key, so this calls it. */
export function pubbPublisher({ appId, secret, apiHost }: PubbConfig): RealtimePublisher {
  return {
    enabled: true,
    async publish(channelList, event, data, idempotencyKey) {
      const response = await fetch(`${apiHost}/api/apps/${encodeURIComponent(appId)}/events`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${secret}`,
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({ channel: [...channelList], name: event, data }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        // Status only: the body may echo request details.
        throw Object.assign(new Error('Realtime publish failed'), { code: `HTTP_${response.status}` });
      }
    },
  };
}

let publisher: RealtimePublisher | undefined;
let signer: PubbServer | null | undefined;

export function realtime(): RealtimePublisher {
  if (!publisher) {
    const env = serverEnv();
    publisher =
      env.PUBB_APP_ID && env.PUBB_APP_SECRET
        ? pubbPublisher({ appId: env.PUBB_APP_ID, secret: env.PUBB_APP_SECRET, apiHost: env.PUBB_API_HOST })
        : noop;
  }
  return publisher;
}

/** Signs private channel subscriptions; null when realtime is not configured. */
export function channelSigner(): PubbServer | null {
  if (signer === undefined) {
    const env = serverEnv();
    signer =
      env.PUBB_APP_ID && env.PUBB_APP_SECRET && env.NEXT_PUBLIC_PUBB_APP_KEY
        ? new PubbServer({
            appId: env.PUBB_APP_ID,
            key: env.NEXT_PUBLIC_PUBB_APP_KEY,
            secret: env.PUBB_APP_SECRET,
            apiHost: env.PUBB_API_HOST,
          })
        : null;
  }
  return signer;
}

/** Test helpers: replace the publisher / signer (undefined = read the environment again). */
export function setRealtimeForTests(replacement: RealtimePublisher | undefined, replacementSigner?: PubbServer | null) {
  publisher = replacement;
  signer = replacementSigner;
}
