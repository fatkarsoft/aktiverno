import { PUT as putPool } from '@/app/api/v1/activities/[id]/pool/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { POST as postBooking } from '@/app/api/v1/bookings/route';
import { POST as postAgencyBooking } from '@/app/api/v1/providers/[providerId]/bookings/route';
import { POST as postResourcePool } from '@/app/api/v1/resource-pools/route';
import { addDays } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { call, createOrganization, verifiedUser } from './api-client';
import { BASE_URL, type CookieJar } from './auth-helpers';

/**
 * Booking fixtures (ADR-0016): activities booked by resource count for a fixed duration at the start times their opening
 * hours give. Default activity: open every day 09:00–19:00, 60 minutes → start times 09:00 … 18:00.
 */
export type Jar = CookieJar;

export const ok = async (response: Response, status = 200) => {
  if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
  return response.json();
};

export const today = () => utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
/** A calendar day `days` from today (organization time zone). */
export const dayAhead = (days: number) => addDays(today(), days);

/** A signed-in owner of a new provider or agency. */
export async function organization(kind: 'PROVIDER' | 'AGENCY' = 'PROVIDER') {
  const user = await verifiedUser();
  return { ...user, ...(await createOrganization(user, { kind })) };
}

export async function resourcePool(jar: Jar, quantity: number, name = `Havuz ${Math.random().toString(36).slice(2)}`) {
  return (await ok(await call(postResourcePool, jar, { body: { name, kind: 'ATV', quantity } }), 201)).id as string;
}

export const everyDay = (open = '09:00', close = '19:00') =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open, close }));

/**
 * An activity on sale: `units` resources (a new pool) or an existing `poolId`, `duration` minutes, opening hours (every
 * day 09:00–19:00 unless given).
 */
export async function activity(
  jar: Jar,
  opts: {
    units?: number;
    poolId?: string;
    duration?: number;
    openingHours?: { weekday: number; open: string; close: string }[];
    name?: string;
    /** Activity type; 'ATV' turns on the riders-per-vehicle rule (`ridersRange`), so the default is a neutral one. */
    type?: string;
    activate?: boolean;
  } = {},
) {
  // Settings the API would refuse fail here, before anything is created, so a retry starts from a clean organization.
  const duration = opts.duration ?? 60;
  if (!Number.isInteger(duration) || duration < 5 || duration > 1440) throw new Error(`invalid duration ${duration}`);
  const poolId = opts.poolId ?? (await resourcePool(jar, opts.units ?? 5));
  const { id } = await ok(
    await call(postActivity, jar, { body: { type: opts.type ?? 'Tur', name: opts.name ?? 'Test Turu' } }),
    201,
  );
  await ok(
    await call(patchActivity, jar, {
      id,
      method: 'PATCH',
      body: { durationMinutes: duration, openingHours: opts.openingHours ?? everyDay() },
    }),
  );
  await ok(await call(putPool, jar, { id, method: 'PUT', body: { poolId } }));
  if (opts.activate !== false) await ok(await call(postStatus, jar, { id, body: { status: 'ACTIVE' } }));
  return { activityId: id as string, poolId };
}

export const guest = { leadGuestName: 'Ayşe Yılmaz', leadGuestPhone: '+90 555 000 00 00' };

/** The booking fields for `units` resources at `start` (`YYYY-MM-DDTHH:mm`); one person per resource unless given. */
export const slot = (activityId: string, start: string, units = 1, participants = units) => ({
  activityId,
  start,
  units,
  participants,
  ...guest,
});

function post(handler: typeof postBooking, url: string, jar: Jar, body: unknown, key?: string, params = {}) {
  const headers = new Headers({ cookie: jar.header(), origin: BASE_URL, 'content-type': 'application/json' });
  if (key) headers.set('idempotency-key', key);
  return handler(new Request(url, { method: 'POST', headers, body: JSON.stringify(body) }), {
    params: Promise.resolve(params),
  });
}

/**
 * The provider's own booking (staff). Prices are the provider's (ADR-0014): 900 TL per resource unless the body sets a
 * price (or `noPrice`).
 */
export function book(jar: Jar, body: Record<string, unknown>, key?: string) {
  const { noPrice, ...rest } = body;
  const price = 'unitPriceMinor' in body || 'totalMinor' in body || noPrice ? {} : { unitPriceMinor: 90_000 };
  return post(postBooking, `${BASE_URL}/api/v1/bookings`, jar, { ...price, ...rest }, key);
}

/** An agency's booking request at a provider (no price, ADR-0014). */
export function agencyBook(jar: Jar, providerId: string, body: Record<string, unknown>, key?: string) {
  return post(
    postAgencyBooking as typeof postBooking,
    `${BASE_URL}/api/v1/providers/${providerId}/bookings`,
    jar,
    body,
    key,
    { providerId },
  );
}
