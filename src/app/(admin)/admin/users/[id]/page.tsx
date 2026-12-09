import { ArrowLeft } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AdminUserDetail } from '@/features/admin/user-detail';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { adminGetUser } from '@/modules/organizations';
import { isUuid } from '@/shared/ids';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('admin.users'))('title') };
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const t = await getTranslations('admin.users');
  const ctx = await requirePlatformAdminPage();
  const user = await adminGetUser(ctx, id).catch(() => null);
  if (!user) notFound();
  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/users"
        className="flex items-center gap-1 text-sm font-semibold text-tertiary hover:text-secondary"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('back')}
      </Link>
      <AdminUserDetail key={user.userId} user={user} />
    </div>
  );
}
