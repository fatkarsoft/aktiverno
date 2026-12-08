import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AdminCreateOrganizationForm } from '@/features/admin/create-organization-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('admin.create'))('title') };
}

export default async function AdminCreateOrganizationPage() {
  const t = await getTranslations('admin.create');
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-primary">{t('title')}</h1>
        <p className="text-sm text-tertiary">{t('subtitle')}</p>
      </div>
      <AdminCreateOrganizationForm />
    </div>
  );
}
