import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { InfoPanel, SideLayout } from '@/features/shared/side-layout';
import { Button } from '@/ui/components/base/buttons/button';
import { OrganizationSettingsForm } from '@/features/organizations/organization-settings-form';
import { requireWorkspace } from '@/features/organizations/workspace';
import { SupportAccessList } from '@/features/organizations/support-access-list';
import { getActiveOrganization, listOwnSupportAccesses } from '@/modules/organizations';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('org.settings'))('title') };
}

export default async function OrganizationSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ supportCursor?: string | string[] }>;
}) {
  const t = await getTranslations('org');
  const th = await getTranslations('help');
  const { active } = await requireWorkspace();
  const { organization, membership } = await getActiveOrganization(active);
  const ts = await getTranslations('support');
  const supportCursor = (await searchParams).supportCursor;
  const cursor = typeof supportCursor === 'string' ? supportCursor : undefined;
  const supportAccesses = membership.permissions.includes('audit:read')
    ? await listOwnSupportAccesses(active, { limit: 10, ...(cursor ? { cursor } : {}) }).catch(() =>
        // a stale or edited cursor: show the newest page
        listOwnSupportAccesses(active, { limit: 10 }),
      )
    : null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-primary">{t('settings.title')}</h1>
        <p className="text-sm text-tertiary">
          {t('settings.subtitle')} {t('settings.yourRole')}:{' '}
          {membership.roles.map((role) => t(`roles.${role}`)).join(', ')}
        </p>
      </div>
      <SideLayout
        aside={
          <>
            <InfoPanel
              title={th('title')}
              items={[
                { term: th('org.kind'), description: th('org.kindDesc', { kind: t(`kinds.${organization.kind}`) }) },
                { term: th('org.role'), description: membership.roles.map((role) => t(`roles.${role}`)).join(', ') },
                { term: th('org.team'), description: th('org.teamDesc') },
                {
                  term: th('org.visible'),
                  description: organization.kind === 'PROVIDER' ? th('org.visibleProvider') : th('org.visibleAgency'),
                },
              ]}
            />
            {supportAccesses && (
              <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-5 shadow-xs md:p-6">
                <div className="flex flex-col gap-1">
                  <h2 className="text-md font-semibold text-primary">{ts('tenantTitle')}</h2>
                  <p className="text-sm text-tertiary">{ts('tenantHint')}</p>
                </div>
                <SupportAccessList accesses={supportAccesses.data} empty={ts('tenantEmpty')} />
                {(cursor || supportAccesses.nextCursor) && (
                  <div className="flex flex-wrap gap-2">
                    {cursor && (
                      <Button size="sm" color="secondary" href="/settings/organization">
                        {ts('newest')}
                      </Button>
                    )}
                    {supportAccesses.nextCursor && (
                      <Button
                        size="sm"
                        color="secondary"
                        href={`/settings/organization?supportCursor=${supportAccesses.nextCursor}`}
                      >
                        {ts('older')}
                      </Button>
                    )}
                  </div>
                )}
              </section>
            )}
          </>
        }
      >
        <OrganizationSettingsForm
          // remount per organization: client state must never carry one organization's values into another
          key={organization.id}
          organizationId={organization.id}
          canEdit={membership.permissions.includes('organization:update')}
          initial={{
            name: organization.name,
            legalName: organization.legalName,
            kind: organization.kind,
            taxNumber: organization.taxNumber ?? '',
            contactEmail: organization.contactEmail ?? '',
            contactPhone: organization.contactPhone ?? '',
          }}
        />
      </SideLayout>
    </div>
  );
}
