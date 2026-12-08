import { Building07 } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { SignOutButton } from '@/features/auth/sign-out-button';
import { getWorkspace } from '@/features/organizations/workspace';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('org.noOrganization'))('title') };
}

/** A signed-in user without an organization (removed, or not yet assigned). Accounts are managed by Aktiverno. */
export default async function NoOrganizationPage() {
  const t = await getTranslations('org.noOrganization');
  const workspace = await getWorkspace();
  if (!workspace) redirect('/sign-in');
  if (workspace.active) redirect('/');
  if (workspace.user.isPlatformAdmin) redirect('/admin');
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <FeaturedIcon icon={Building07} color="gray" theme="modern" size="lg" />
      <div className="flex flex-col gap-2">
        <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
        <p className="text-md text-tertiary">{t('body', { email: workspace.user.email })}</p>
      </div>
      <SignOutButton />
    </div>
  );
}
