'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import type { InvitationView, MemberView, Role } from '@/modules/organizations/contracts/views';
import { Avatar } from '@/ui/components/base/avatar/avatar';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { apiRequest, type Problem } from './api-client';
import { teamErrorKey } from './team-error';

const ROLE_ORDER: Role[] = ['owner', 'manager', 'reservationStaff', 'salesStaff', 'operationsStaff'];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase())
    .join('');

/** Team page: members (role change, remove, leave) and invitations. Actions are permission-gated on the server too. */
export function TeamManager({
  organizationId,
  members,
  invitations,
  can,
  isOwner,
}: {
  organizationId: string;
  members: MemberView[];
  invitations: InvitationView[] | null;
  can: { update: boolean; remove: boolean; invite: boolean };
  isOwner: boolean;
}) {
  const t = useTranslations('org');
  const format = useFormatter();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Roles this user may assign: only owners can grant the owner role.
  const assignable = ROLE_ORDER.filter((role) => role !== 'owner' || isOwner);
  const roleOptions = (current: Role | null) =>
    ROLE_ORDER.filter((role) => assignable.includes(role) || role === current).map((role) => ({
      value: role,
      label: t(`roles.${role}`),
    }));

  const run = async (action: () => Promise<{ ok: true } | { ok: false; problem: Problem }>, success?: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      if (!result.ok) {
        // Another tab switched organizations: show the message and reload this page for the active organization.
        if (result.problem.status === 412) router.refresh();
        return setError(t(`team.errors.${teamErrorKey(result.problem)}`));
      }
      if (success) setNotice(success);
      setConfirming(null);
      router.refresh();
    } catch {
      setError(t('team.errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  // Every request names the organization shown here, so a switch in another tab cannot redirect the action.
  const scoped = { 'x-organization-id': organizationId };

  const changeRole = (member: MemberView, role: string) =>
    run(() => apiRequest(`/api/v1/members/${member.memberId}`, { method: 'PATCH', body: { role }, headers: scoped }));
  const remove = (member: MemberView) =>
    run(async () => {
      const result = await apiRequest(`/api/v1/members/${member.memberId}`, { method: 'DELETE', headers: scoped });
      if (result.ok && member.isYou) router.replace('/');
      return result;
    });
  const cancel = (invitation: InvitationView) =>
    run(() => apiRequest(`/api/v1/invitations/${invitation.invitationId}`, { method: 'DELETE', headers: scoped }));

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Role>('reservationStaff');
  const invite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = inviteEmail.trim();
    void run(
      async () => {
        const result = await apiRequest('/api/v1/invitations', {
          method: 'POST',
          body: { email, role: inviteRole },
          headers: scoped,
        });
        if (result.ok) setInviteEmail('');
        return result;
      },
      t('team.invite.sent', { email }),
    );
  };

  return (
    <div className="flex flex-col gap-8">
      {error && <FormAlert>{error}</FormAlert>}
      {notice && <FormAlert tone="info">{notice}</FormAlert>}

      <section className="overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
        <ul className="divide-y divide-secondary">
          {members.map((member) => (
            <li
              key={member.memberId}
              className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar size="md" initials={initials(member.name)} alt={member.name} />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-semibold text-primary">
                    {member.name} {member.isYou && <span className="font-normal text-tertiary">({t('team.you')})</span>}
                  </span>
                  <span className="truncate text-sm text-tertiary">{member.email}</span>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {can.update && (isOwner || member.role !== 'owner') ? (
                  <NativeSelect
                    aria-label={t('team.changeRole', { name: member.name })}
                    className="w-52"
                    value={member.role ?? ''}
                    disabled={busy}
                    onChange={(event) => void changeRole(member, event.target.value)}
                    options={roleOptions(member.role)}
                  />
                ) : (
                  <span className="w-52 text-sm text-secondary">{member.role ? t(`roles.${member.role}`) : '—'}</span>
                )}
                {(member.isYou || (can.remove && (isOwner || member.role !== 'owner'))) &&
                  (confirming === member.memberId ? (
                    <span className="flex items-center gap-2">
                      <span className="hidden text-sm text-secondary lg:inline">
                        {member.isYou ? t('team.leaveConfirm') : t('team.removeConfirm', { name: member.name })}
                      </span>
                      <Button
                        size="sm"
                        color="primary-destructive"
                        isLoading={busy}
                        onPress={() => void remove(member)}
                      >
                        {member.isYou ? t('team.leave') : t('team.remove')}
                      </Button>
                      <Button size="sm" color="secondary" onPress={() => setConfirming(null)}>
                        {t('onboarding.cancel')}
                      </Button>
                    </span>
                  ) : (
                    <Button size="sm" color="tertiary" onPress={() => setConfirming(member.memberId)}>
                      {member.isYou ? t('team.leave') : t('team.remove')}
                    </Button>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {can.invite && invitations && (
        <>
          <section className="flex flex-col gap-4">
            <h2 className="text-md font-semibold text-primary">{t('team.invite.title')}</h2>
            <form onSubmit={invite} className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <Input
                className="flex-1"
                label={t('team.invite.email')}
                type="email"
                name="email"
                value={inviteEmail}
                onChange={setInviteEmail}
                isRequired
                hideRequiredIndicator
                placeholder="ornek@sirket.com"
              />
              <NativeSelect
                label={t('team.role')}
                className="sm:w-56"
                value={inviteRole}
                onChange={(event) => setInviteRole(event.target.value as Role)}
                options={assignable.map((role) => ({ value: role, label: t(`roles.${role}`) }))}
              />
              <Button type="submit" size="md" isLoading={busy} showTextWhileLoading>
                {t('team.invite.submit')}
              </Button>
            </form>
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="text-md font-semibold text-primary">{t('team.pending.title')}</h2>
            {invitations.length === 0 ? (
              <p className="text-sm text-tertiary">{t('team.pending.empty')}</p>
            ) : (
              <ul className="divide-y divide-secondary overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
                {invitations.map((invitation) => (
                  <li
                    key={invitation.invitationId}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between md:px-6"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-semibold text-primary">{invitation.email}</span>
                      <span className="text-sm text-tertiary">
                        {invitation.role ? t(`roles.${invitation.role}`) : '—'} ·{' '}
                        {t('team.pending.invitedBy', { name: invitation.invitedBy })} ·{' '}
                        {t('team.pending.expires', {
                          date: format.dateTime(new Date(invitation.expiresAt), { dateStyle: 'medium' }),
                        })}
                      </span>
                    </div>
                    <Button size="sm" color="tertiary" isDisabled={busy} onPress={() => void cancel(invitation)}>
                      {t('team.pending.cancel')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
