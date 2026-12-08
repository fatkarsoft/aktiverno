import { AlertCircle } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { AuthHeading } from '@/features/auth/auth-card';
import { InvitationResponse } from '@/features/organizations/invitation-response';
import { getWorkspaceContext } from '@/features/organizations/workspace';
import { listMyInvitations } from '@/modules/organizations';
import { Button } from '@/ui/components/base/buttons/button';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('org.invitation'))('title') };
}

/** Landing page of the invitation email link. Anonymous visitors sign in (or sign up) first and come back. */
export default async function InvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getWorkspaceContext();
  if (!ctx) redirect(`/sign-in?next=${encodeURIComponent(`/invitations/${id}`)}`);
  const t = await getTranslations('org.invitation');
  const invitation = (await listMyInvitations(ctx)).find((item) => item.invitationId === id);
  if (!invitation) {
    return (
      <div className="flex flex-col gap-8">
        <AuthHeading icon={AlertCircle} color="error" title={t('notFoundTitle')}>
          {t('notFoundBody')}
        </AuthHeading>
        <Button size="lg" href="/">
          {t('home')}
        </Button>
      </div>
    );
  }
  return <InvitationResponse invitation={invitation} />;
}
