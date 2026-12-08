import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { requireWorkspace } from '@/features/organizations/workspace';
import { PoolDetail } from '@/features/resources/pool-detail';
import { getPool } from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { isUuid } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('resources'))('title') };
}

export default async function PoolPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  if (!isUuid(id)) notFound();
  const detail = await getPool(active, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  });
  if (!detail) notFound();
  return (
    <div className="max-w-5xl">
      <PoolDetail
        key={`${active.organization.organizationId}:${id}`}
        organizationId={active.organization.organizationId}
        timeZone={TIME_ZONE}
        pool={detail.pool}
        units={detail.units}
        unavailability={detail.unavailability}
        can={{
          manage: active.permissions.includes('resource:manage'),
          unavailability: active.permissions.includes('resource-unavailability:manage'),
        }}
      />
    </div>
  );
}
