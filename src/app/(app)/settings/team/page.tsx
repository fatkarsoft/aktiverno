import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TeamManager } from '@/features/organizations/team-manager';
import { requireWorkspace } from '@/features/organizations/workspace';
import { listInvitations, listMembers } from '@/modules/organizations';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('org.team'))('title') };
}

export default async function TeamPage() {
  const t = await getTranslations('org.team');
  const { active } = await requireWorkspace();
  const can = {
    update: active.permissions.includes('member:update'),
    remove: active.permissions.includes('member:remove'),
    invite: active.permissions.includes('member:invite'),
  };
  const [members, invitations] = await Promise.all([listMembers(active), can.invite ? listInvitations(active) : null]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-primary">{t('title')}</h1>
        <p className="text-sm text-tertiary">{t('subtitle')}</p>
      </div>
      <TeamManager
        key={active.organization.organizationId}
        organizationId={active.organization.organizationId}
        members={members}
        invitations={invitations}
        can={can}
        isOwner={active.organization.roles.includes('owner')}
      />
    </div>
  );
}
