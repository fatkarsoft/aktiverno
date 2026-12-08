import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { OrganizationSettingsForm } from '@/features/organizations/organization-settings-form';
import { requireWorkspace } from '@/features/organizations/workspace';
import { getActiveOrganization } from '@/modules/organizations';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('org.settings'))('title') };
}

export default async function OrganizationSettingsPage() {
  const t = await getTranslations('org');
  const { active } = await requireWorkspace();
  const { organization, membership } = await getActiveOrganization(active);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-primary">{t('settings.title')}</h1>
        <p className="text-sm text-tertiary">
          {t('settings.subtitle')} {t('settings.yourRole')}:{' '}
          {membership.roles.map((role) => t(`roles.${role}`)).join(', ')}
        </p>
      </div>
      <OrganizationSettingsForm
        // remount per organization: client state must never carry one organization's values into another
        key={organization.id}
        organizationId={organization.id}
        canEdit={membership.permissions.includes('organization:update')}
        initial={{
          name: organization.name,
          legalName: organization.legalName,
          capabilities: organization.capabilities,
          country: organization.country,
          timeZone: organization.timeZone,
          defaultCurrency: organization.defaultCurrency as 'TRY' | 'EUR' | 'USD',
          defaultLocale: organization.defaultLocale as 'tr' | 'en',
          taxNumber: organization.taxNumber ?? '',
          contactEmail: organization.contactEmail ?? '',
          contactPhone: organization.contactPhone ?? '',
        }}
      />
    </div>
  );
}
