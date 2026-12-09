'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import { SetPasswordLinkBox } from '@/features/organizations/set-password-link';
import type {
  AdminMemberView,
  OrganizationProfileView,
  SetPasswordLink,
} from '@/modules/organizations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { LinkRow } from '@/features/shared/link-row';

/** Platform admin view of one organization: profile, suspend/reactivate, members and set-password links. */
export function AdminOrganizationDetail({
  organization,
  members,
}: {
  organization: OrganizationProfileView;
  members: AdminMemberView[];
}) {
  const t = useTranslations('admin');
  const tOrg = useTranslations('org');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [issued, setIssued] = useState<{ name: string; link: SetPasswordLink } | null>(null);
  const url = `/api/v1/admin/organizations/${organization.id}`;

  const setStatus = async (status: 'ACTIVE' | 'SUSPENDED') => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest(url, { method: 'PATCH', body: { status } });
      if (!result.ok) return setError(t('errors.generic'));
      setNotice(status === 'SUSPENDED' ? t('detail.suspended') : t('detail.reactivated'));
      setConfirming(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const newLink = async (member: AdminMemberView) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setIssued(null);
    try {
      const result = await apiRequest<SetPasswordLink>(`${url}/members/${member.memberId}/set-password-link`, {
        method: 'POST',
      });
      if (!result.ok) {
        const reason = (result.problem as { reason?: unknown }).reason;
        return setError(reason === 'PASSWORD_ALREADY_SET' ? t('errors.PASSWORD_ALREADY_SET') : t('errors.generic'));
      }
      setIssued({ name: member.name, link: result.data });
    } finally {
      setBusy(false);
    }
  };

  const rows: [string, string | null][] = [
    [t('detail.legalName'), organization.legalName],
    [t('detail.taxNumber'), organization.taxNumber],
    [t('detail.contactEmail'), organization.contactEmail],
    [t('detail.contactPhone'), organization.contactPhone],
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-display-xs font-semibold text-primary">{organization.name}</h1>
          <div className="flex items-center gap-2">
            <Badge color="brand" size="sm">
              {tOrg(`kinds.${organization.kind}`)}
            </Badge>
            <Badge color={organization.status === 'ACTIVE' ? 'success' : 'error'} size="sm">
              {t(`status.${organization.status}`)}
            </Badge>
          </div>
        </div>
        {organization.status === 'SUSPENDED' ? (
          <Button size="md" color="primary" isLoading={busy} onPress={() => void setStatus('ACTIVE')}>
            {t('detail.reactivate')}
          </Button>
        ) : confirming ? (
          <div className="flex max-w-md flex-col gap-2 sm:items-end">
            <span className="text-sm text-secondary">{t('detail.suspendConfirm')}</span>
            <div className="flex gap-2">
              <Button size="sm" color="secondary" onPress={() => setConfirming(false)}>
                {t('create.cancel')}
              </Button>
              <Button
                size="sm"
                color="primary-destructive"
                isLoading={busy}
                onPress={() => void setStatus('SUSPENDED')}
              >
                {t('detail.suspend')}
              </Button>
            </div>
          </div>
        ) : (
          <Button size="md" color="secondary-destructive" onPress={() => setConfirming(true)}>
            {t('detail.suspend')}
          </Button>
        )}
      </div>

      {error && <FormAlert>{error}</FormAlert>}
      {notice && <FormAlert tone="info">{notice}</FormAlert>}
      {issued && <SetPasswordLinkBox link={issued.link} name={issued.name} />}

      {/* Wide screens: profile and members side by side (owner request 2026-12-09). */}
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-md font-semibold text-primary">{t('detail.profile')}</h2>
            <Button size="sm" color="link-color" href={`/admin/audit?organizationId=${organization.id}`}>
              {t('detail.auditLink')}
            </Button>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            {rows.map(([label, value]) => (
              <div key={label} className="flex flex-col gap-1">
                <dt className="text-sm text-tertiary">{label}</dt>
                <dd className="text-sm font-medium text-primary">{value || '—'}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="flex flex-col gap-4">
          <h2 className="text-md font-semibold text-primary">{t('detail.members')}</h2>
          <ul className="divide-y divide-secondary overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
            {members.map((member) => (
              <LinkRow
                as="li"
                key={member.memberId}
                href={`/admin/users/${member.userId}`}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6"
              >
                <div className="flex min-w-0 flex-col">
                  <Link
                    href={`/admin/users/${member.userId}`}
                    className="truncate text-sm font-semibold text-primary hover:underline"
                  >
                    {member.name}
                  </Link>
                  <span className="truncate text-sm text-tertiary">
                    {member.email} · {member.role ? tOrg(`roles.${member.role}`) : '—'}
                  </span>
                </div>
                {!member.passwordSet && (
                  <div className="flex items-center gap-3">
                    <Badge color="warning" size="sm">
                      {t('detail.passwordPending')}
                    </Badge>
                    <Button size="sm" color="secondary" isDisabled={busy} onPress={() => void newLink(member)}>
                      {t('detail.newLink')}
                    </Button>
                  </div>
                )}
              </LinkRow>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
