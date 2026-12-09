import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AdminCreateOrganizationForm } from '@/features/admin/create-organization-form';
import { InfoPanel, SideLayout } from '@/features/shared/side-layout';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('admin.create'))('title') };
}

export default async function AdminCreateOrganizationPage() {
  const t = await getTranslations('admin.create');
  const th = await getTranslations('help');
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-primary">{t('title')}</h1>
        <p className="text-sm text-tertiary">{t('subtitle')}</p>
      </div>
      <SideLayout
        aside={
          <InfoPanel
            title={th('title')}
            items={[
              { term: th('admin.kinds'), description: th('admin.kindsDesc') },
              { term: th('admin.owner'), description: th('admin.ownerDesc') },
              { term: th('admin.link'), description: th('admin.linkDesc') },
              { term: th('admin.later'), description: th('admin.laterDesc') },
            ]}
          />
        }
      >
        <AdminCreateOrganizationForm />
      </SideLayout>
    </div>
  );
}
