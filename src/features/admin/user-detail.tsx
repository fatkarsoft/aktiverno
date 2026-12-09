'use client';

import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import { SetPasswordLinkBox } from '@/features/organizations/set-password-link';
import type { AdminUserDetail as UserView, SetPasswordLink } from '@/modules/organizations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { LinkRow } from '@/features/shared/link-row';

/**
 * Platform admin view of one account (SPR-011-T001): memberships, session activity, block/unblock, sign out
 * everywhere and a new set-password link. Platform admin accounts are read-only here (managed through the CLI).
 */
export function AdminUserDetail({ user }: { user: UserView }) {
  const t = useTranslations('admin');
  const tOrg = useTranslations('org');
  const format = useFormatter();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [link, setLink] = useState<SetPasswordLink | null>(null);
  const url = `/api/v1/admin/users/${user.userId}`;
  const dateTime = (iso: string | null) =>
    iso ? format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' }) : '—';

  const run = async (action: () => Promise<{ ok: boolean; problem?: unknown }>, done: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setLink(null);
    try {
      const result = await action();
      if (!result.ok) {
        const reason = (result.problem as { reason?: unknown } | undefined)?.reason;
        return setError(reason === 'PASSWORD_ALREADY_SET' ? t('errors.PASSWORD_ALREADY_SET') : t('errors.generic'));
      }
      setNotice(done);
      setConfirming(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const block = (blocked: boolean) =>
    run(
      () => apiRequest(url, { method: 'PATCH', body: { blocked } }),
      blocked ? t('users.blockedDone') : t('users.unblockedDone'),
    );
  const signOut = () => run(() => apiRequest(`${url}/sessions`, { method: 'DELETE' }), t('users.signedOutDone'));
  const newLink = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<SetPasswordLink>(`${url}/set-password-link`, { method: 'POST' });
      if (!result.ok) {
        const reason = (result.problem as { reason?: unknown }).reason;
        return setError(reason === 'PASSWORD_ALREADY_SET' ? t('errors.PASSWORD_ALREADY_SET') : t('errors.generic'));
      }
      setLink(result.data);
    } finally {
      setBusy(false);
    }
  };

  const facts: [string, string][] = [
    [t('users.email'), user.email],
    [t('users.created'), dateTime(user.createdAt)],
    [t('users.lastActive'), dateTime(user.lastActiveAt)],
    [t('users.sessions'), String(user.activeSessions)],
    [t('users.password'), user.passwordSet ? t('users.passwordSet') : t('detail.passwordPending')],
    ...(user.blockedAt ? ([[t('users.blockedAt'), dateTime(user.blockedAt)]] as [string, string][]) : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="truncate text-display-xs font-semibold text-primary">{user.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            {user.isPlatformAdmin && (
              <Badge color="brand" size="sm">
                {t('users.statuses.admin')}
              </Badge>
            )}
            <Badge color={user.blocked ? 'error' : 'success'} size="sm">
              {t(user.blocked ? 'users.statuses.blocked' : 'users.statuses.active')}
            </Badge>
          </div>
        </div>
        {!user.isPlatformAdmin && (
          <div className="flex flex-wrap gap-2 sm:justify-end">
            {!user.passwordSet && (
              <Button size="md" color="secondary" isDisabled={busy} onPress={() => void newLink()}>
                {t('detail.newLink')}
              </Button>
            )}
            {!user.blocked && user.activeSessions > 0 && (
              <Button size="md" color="secondary" isDisabled={busy} onPress={() => void signOut()}>
                {t('users.signOut')}
              </Button>
            )}
            {user.blocked ? (
              <Button size="md" color="primary" isLoading={busy} onPress={() => void block(false)}>
                {t('users.unblock')}
              </Button>
            ) : (
              !confirming && (
                <Button size="md" color="secondary-destructive" onPress={() => setConfirming(true)}>
                  {t('users.block')}
                </Button>
              )
            )}
          </div>
        )}
      </div>

      {confirming && (
        <div className="flex flex-col gap-3 rounded-xl border border-error_subtle bg-error-primary p-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-secondary">{t('users.blockConfirm')}</span>
          <div className="flex gap-2">
            <Button size="sm" color="secondary" onPress={() => setConfirming(false)}>
              {t('create.cancel')}
            </Button>
            <Button size="sm" color="primary-destructive" isLoading={busy} onPress={() => void block(true)}>
              {t('users.block')}
            </Button>
          </div>
        </div>
      )}
      {user.isPlatformAdmin && <FormAlert tone="info">{t('users.adminReadOnly')}</FormAlert>}
      {error && <FormAlert>{error}</FormAlert>}
      {notice && <FormAlert tone="info">{notice}</FormAlert>}
      {link && <SetPasswordLinkBox link={link} name={user.name} />}

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
          <h2 className="text-md font-semibold text-primary">{t('users.account')}</h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col gap-1">
                <dt className="text-sm text-tertiary">{label}</dt>
                <dd className="truncate text-sm font-medium text-primary">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-md font-semibold text-primary">{t('users.memberships')}</h2>
            <Button size="sm" color="link-color" href={`/admin/audit?actorUserId=${user.userId}`}>
              {t('users.auditLink')}
            </Button>
          </div>
          {user.memberships.length === 0 ? (
            <p className="text-sm text-tertiary">{t('users.noMemberships')}</p>
          ) : (
            <ul className="divide-y divide-secondary">
              {user.memberships.map((m) => (
                <LinkRow
                  as="li"
                  key={m.organizationId}
                  href={`/admin/organizations/${m.organizationId}`}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <Link
                    href={`/admin/organizations/${m.organizationId}`}
                    className="min-w-0 truncate text-sm font-semibold text-primary hover:underline"
                  >
                    {m.name}
                  </Link>
                  <span className="shrink-0 text-sm text-tertiary">
                    {tOrg(`kinds.${m.kind}`)} · {m.role ? tOrg(`roles.${m.role}`) : '—'}
                  </span>
                </LinkRow>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
