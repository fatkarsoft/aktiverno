import { getSellableActivity, listSellableActivities, type ActivityView } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import { activeProvider, authorizeForKind, type ProviderSummary } from '@/modules/organizations';

/**
 * What an agency sees of a provider's activities (S7, ADR-0012/0016): only activities on sale, only what is needed to
 * choose and book. Resources and their counts stay with the provider; agencies see free counts per start time.
 */
export type OfferView = {
  id: string;
  type: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  openingHours: ActivityView['openingHours'];
  /** The provider's cancellation policy text and cut-off (organization defaults, Q-05/Q-06). */
  cancellationPolicy: string | null;
  cancellationCutoffMinutes: number;
};

/** Agencies see no prices (ADR-0014): the provider prices each request when confirming it. */
function offerOf(a: ActivityView): OfferView {
  return {
    id: a.id,
    type: a.type,
    name: a.name,
    description: a.description,
    durationMinutes: a.durationMinutes,
    openingHours: a.openingHours,
    cancellationPolicy: a.cancellationPolicy,
    cancellationCutoffMinutes: a.cancellationCutoffMinutes,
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
