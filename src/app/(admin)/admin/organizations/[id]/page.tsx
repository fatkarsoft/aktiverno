import { ArrowLeft } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AdminOrganizationDetail } from '@/features/admin/organization-detail';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { adminGetOrganization } from '@/modules/organizations';
import { isUuid } from '@/shared/ids';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('admin.list'))('title') };
}

export default async function AdminOrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const t = await getTranslations('admin.detail');
  const ctx = await requirePlatformAdminPage();
  const data = await adminGetOrganization(ctx, id).catch(() => null);
  if (!data) notFound();
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Link href="/admin" className="flex items-center gap-1 text-sm font-semibold text-tertiary hover:text-secondary">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('back')}
      </Link>
      <AdminOrganizationDetail key={data.organization.id} organization={data.organization} members={data.members} />
    </div>
  );
}
