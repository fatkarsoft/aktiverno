import { getSellableActivity, listSellableActivities, priceOn, type ActivityView } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { activeProvider, authorizeForKind, type ProviderSummary } from '@/modules/organizations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';

/**
 * What an agency sees of a provider's activities (S7, ADR-0012): only activities on sale, only what is needed to choose
 * and book. Internal settings (preparation/buffer times, resource rules, manual prices) stay with the provider.
 */
export type OfferView = {
  id: string;
  type: string;
  name: string;
  description: string | null;
  bookingMode: ActivityView['bookingMode'];
  bookingUnit: ActivityView['bookingUnit'];
  durationMinutes: number | null;
  rentalMinMinutes: number | null;
  rentalMaxMinutes: number | null;
  rentalStepMinutes: number | null;
  openingHours: ActivityView['openingHours'];
  minParticipants: number | null;
  maxParticipantsPerBooking: number | null;
  meetingPoint: string | null;
  requirements: string | null;
  cancellationPolicy: string | null;
  cancellationCutoffMinutes: number;
  categories: { code: string; name: string; minAge: number | null; maxAge: number | null }[];
  /** Today's list prices per category (or per resource, code null); null when not set. */
  todayPrices: { categoryCode: string | null; amountMinor: number | null }[];
};

async function offerOf(providerId: string, a: ActivityView): Promise<OfferView> {
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const codes = a.bookingUnit === 'PARTICIPANT' ? a.categories.map((c) => c.code) : [null];
  const todayPrices = await Promise.all(
    codes.map(async (categoryCode) => ({
      categoryCode,
      amountMinor: (await priceOn(providerId, a.id, categoryCode, today))?.amountMinor ?? null,
    })),
  );
  return {
    id: a.id,
    type: a.type,
    name: a.name,
    description: a.description,
    bookingMode: a.bookingMode,
    bookingUnit: a.bookingUnit,
    durationMinutes: a.durationMinutes,
    rentalMinMinutes: a.rentalMinMinutes,
    rentalMaxMinutes: a.rentalMaxMinutes,
    rentalStepMinutes: a.rentalStepMinutes,
    openingHours: a.openingHours,
    minParticipants: a.minParticipants,
    maxParticipantsPerBooking: a.maxParticipantsPerBooking,
    meetingPoint: a.meetingPoint,
    requirements: a.requirements,
    cancellationPolicy: a.cancellationPolicy,
    cancellationCutoffMinutes: a.effectiveCancellationCutoffMinutes,
    categories: a.categories.map(({ code, name, minAge, maxAge }) => ({ code, name, minAge, maxAge })),
    todayPrices,
  };
}

/** A provider and its activities on sale (`availability:read`, agencies only). */
export async function listProviderOffers(
  ctx: AuthenticatedContext,
  providerId: string,
): Promise<{ provider: ProviderSummary; activities: OfferView[] }> {
  await authorizeForKind(ctx, 'AGENCY', 'availability:read');
  const provider = await activeProvider(providerId);
  const activities = await listSellableActivities(providerId);
  return { provider, activities: await Promise.all(activities.map((a) => offerOf(providerId, a))) };
}

/** One activity on sale at a provider (`availability:read`, agencies only). */
export async function getProviderOffer(
  ctx: AuthenticatedContext,
  providerId: string,
  activityId: string,
): Promise<{ provider: ProviderSummary; activity: OfferView }> {
  await authorizeForKind(ctx, 'AGENCY', 'availability:read');
  const provider = await activeProvider(providerId);
  return { provider, activity: await offerOf(providerId, await getSellableActivity(providerId, activityId)) };
}
