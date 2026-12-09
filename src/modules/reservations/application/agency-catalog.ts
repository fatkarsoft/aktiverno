import { getSellableActivity, listSellableActivities, type ActivityView } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { activeProvider, authorizeForKind, type ProviderSummary } from '@/modules/organizations';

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
};

/** Agencies see no prices (ADR-0014): the provider prices each request when confirming it. */
function offerOf(a: ActivityView): OfferView {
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
  return { provider, activities: activities.map(offerOf) };
}

/** One activity on sale at a provider (`availability:read`, agencies only). */
export async function getProviderOffer(
  ctx: AuthenticatedContext,
  providerId: string,
  activityId: string,
): Promise<{ provider: ProviderSummary; activity: OfferView }> {
  await authorizeForKind(ctx, 'AGENCY', 'availability:read');
  const provider = await activeProvider(providerId);
  return { provider, activity: offerOf(await getSellableActivity(providerId, activityId)) };
}
