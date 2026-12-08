import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ActivityEditor } from '@/features/activities/activity-editor';
import { requireWorkspace } from '@/features/organizations/workspace';
import { getCatalogSettings, getPrices } from '@/modules/catalog';
import { getActivityDetail, listPools } from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { isUuid } from '@/shared/ids';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('activities'))('title') };
}

export default async function ActivityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  if (!isUuid(id)) notFound();
  const detail = await getActivityDetail(active, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  });
  if (!detail) notFound();
  const [pools, defaults, prices] = await Promise.all([
    listPools(active, { includeArchived: true }),
    getCatalogSettings(active),
    getPrices(active, id),
  ]);
  return (
    <div className="max-w-5xl">
      <ActivityEditor
        // remount per organization and activity (form state never carries over)
        key={`${active.organization.organizationId}:${id}`}
        organizationId={active.organization.organizationId}
        detail={detail}
        pools={pools}
        defaults={defaults}
        prices={prices}
        canManage={active.permissions.includes('activity:manage')}
        canManagePrices={active.permissions.includes('pricing:manage')}
      />
    </div>
  );
}
