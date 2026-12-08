'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import type { MemberView, Role, SetPasswordLink } from '@/modules/organizations/contracts/views';
import { Avatar } from '@/ui/components/base/avatar/avatar';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { apiRequest, type Problem } from './api-client';
import { SetPasswordLinkBox } from './set-password-link';
import { teamErrorKey } from './team-error';

const ROLE_ORDER: Role[] = ['owner', 'manager', 'reservationStaff', 'salesStaff', 'operationsStaff'];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase())
    .join('');

/**
 * Team page: members (role change, remove, leave), adding people and set-password links (ADR-0012). Actions are
 * permission-gated on the server too.
 */
export function TeamManager({
  organizationId,
  members,
  can,
  isOwner,
}: {
  organizationId: string;
  members: MemberView[];
  can: { update: boolean; remove: boolean; invite: boolean };
  isOwner: boolean;
}) {
  const t = useTranslations('org');
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The last issued link, shown once (it is not kept anywhere else in the UI).
  const [issued, setIssued] = useState<{ memberId: string; name: string; link: SetPasswordLink } | null>(null);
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
    setIssued(null);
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
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>('reservationStaff');
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newName.trim();
    let link: SetPasswordLink | null = null;
    let memberId = '';
    void run(
      async () => {
        const result = await apiRequest<{ member: MemberView; setPasswordLink: SetPasswordLink }>('/api/v1/members', {
          method: 'POST',
          body: { name, email: newEmail.trim(), role: newRole },
          headers: scoped,
        });
        if (result.ok) {
          setNewName('');
          setNewEmail('');
          link = result.data.setPasswordLink;
          memberId = result.data.member.memberId;
        }
        return result;
      },
      t('team.add.done', { name }),
    ).then(() => {
      if (link) setIssued({ memberId, name, link });
    });
  };
  const newLink = (member: MemberView) => {
    let link: SetPasswordLink | null = null;
    void run(async () => {
      const result = await apiRequest<SetPasswordLink>(`/api/v1/members/${member.memberId}/set-password-link`, {
        method: 'POST',
        headers: scoped,
      });
      if (result.ok) link = result.data;
      return result;
    }).then(() => {
      if (link) setIssued({ memberId: member.memberId, name: member.name, link });
    });
  };

  return (
    <div className="flex flex-col gap-8">
      {error && <FormAlert>{error}</FormAlert>}
      {notice && <FormAlert tone="info">{notice}</FormAlert>}
      {issued && <SetPasswordLinkBox link={issued.link} name={issued.name} />}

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
                {!member.passwordSet && (
                  <Badge color="warning" size="sm">
                    {t('team.passwordPending')}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-3">
                {can.invite && !member.passwordSet && (isOwner || member.role !== 'owner') && (
                  <Button size="sm" color="secondary" isDisabled={busy} onPress={() => newLink(member)}>
                    {t('team.newLink')}
                  </Button>
                )}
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
                        {t('team.cancel')}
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

      {can.invite && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="text-md font-semibold text-primary">{t('team.add.title')}</h2>
            <p className="text-sm text-tertiary">{t('team.add.hint')}</p>
          </div>
          <form onSubmit={add} className="grid gap-4 sm:grid-cols-[1fr_1fr_14rem_auto] sm:items-end">
            <Input
              label={t('team.add.name')}
              name="name"
              value={newName}
              onChange={setNewName}
              isRequired
              hideRequiredIndicator
              maxLength={120}
            />
            <Input
              label={t('team.add.email')}
              type="email"
              name="email"
              value={newEmail}
              onChange={setNewEmail}
              isRequired
              hideRequiredIndicator
              placeholder="ornek@sirket.com"
            />
            <NativeSelect
              label={t('team.role')}
              value={newRole}
              onChange={(event) => setNewRole(event.target.value as Role)}
              options={assignable.map((role) => ({ value: role, label: t(`roles.${role}`) }))}
            />
            <Button type="submit" size="md" isLoading={busy} showTextWhileLoading>
              {t('team.add.submit')}
            </Button>
          </form>
        </section>
      )}
    </div>
  );
}
