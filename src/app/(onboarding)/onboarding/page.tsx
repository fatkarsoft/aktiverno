import { Building07 } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { AuthHeading } from '@/features/auth/auth-card';
import { CreateOrganizationForm } from '@/features/organizations/create-organization-form';
import { InvitationResponse } from '@/features/organizations/invitation-response';
import { getWorkspace } from '@/features/organizations/workspace';
import { listMyInvitations } from '@/modules/organizations';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('org.onboarding'))('title') };
}

/** Create an organization: first-run onboarding, or "New organization" from the switcher. */
export default async function OnboardingPage() {
  const workspace = await getWorkspace();
  if (!workspace) redirect('/sign-in');
  const t = await getTranslations('org');
  const invitations = await listMyInvitations(workspace.ctx);
  return (
    <div className="flex flex-col gap-8">
      {invitations.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-md font-semibold text-primary">{t('invitation.pendingTitle')}</h2>
          {invitations.map((invitation) => (
            <InvitationResponse key={invitation.invitationId} invitation={invitation} compact />
          ))}
          <p className="pt-2 text-center text-sm text-tertiary">{t('invitation.or')}</p>
        </section>
      )}
      <AuthHeading icon={Building07} title={t('onboarding.title')}>
        {t('onboarding.subtitle')}
      </AuthHeading>
      <CreateOrganizationForm canCancel={workspace.memberships.length > 0} />
    </div>
  );
}
