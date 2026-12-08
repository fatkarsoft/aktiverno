import { Building07 } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { AuthHeading } from '@/features/auth/auth-card';
import { CreateOrganizationForm } from '@/features/organizations/create-organization-form';
import { getWorkspace } from '@/features/organizations/workspace';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('org.onboarding'))('title') };
}

/** Create an organization: first-run onboarding, or "New organization" from the switcher. */
export default async function OnboardingPage() {
  const workspace = await getWorkspace();
  if (!workspace) redirect('/sign-in');
  const t = await getTranslations('org.onboarding');
  return (
    <div className="flex flex-col gap-8">
      <AuthHeading icon={Building07} title={t('title')}>
        {t('subtitle')}
      </AuthHeading>
      <CreateOrganizationForm canCancel={workspace.memberships.length > 0} />
    </div>
  );
}
