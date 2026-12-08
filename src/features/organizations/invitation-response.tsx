'use client';

import { Users01 } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AuthHeading, FormAlert } from '@/features/auth/auth-card';
import type { ReceivedInvitation } from '@/modules/organizations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { apiRequest } from './api-client';

/** Accept or decline one invitation (the server checks it is addressed to the signed-in user's email). */
export function InvitationResponse({
  invitation,
  compact = false,
}: {
  invitation: ReceivedInvitation;
  compact?: boolean;
}) {
  const t = useTranslations('org');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'open' | 'declined' | 'error'>('open');

  const respond = async (accept: boolean) => {
    setBusy(true);
    try {
      const result = await apiRequest(
        `/api/v1/me/invitations/${invitation.invitationId}/${accept ? 'accept' : 'decline'}`,
        {
          method: 'POST',
          body: {},
        },
      );
      if (!result.ok) return setState('error');
      if (accept) {
        router.replace('/');
        router.refresh();
      } else {
        setState('declined');
        router.refresh();
      }
    } catch {
      setState('error');
    } finally {
      setBusy(false);
    }
  };

  const text = t('invitation.body', {
    inviter: invitation.inviterName,
    organization: invitation.organizationName,
    role: invitation.role ? t(`roles.${invitation.role}`) : '—',
  });

  if (state === 'declined') return <FormAlert tone="info">{t('invitation.declined')}</FormAlert>;
  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs'
          : 'flex flex-col gap-8'
      }
    >
      {compact ? (
        <p className="text-sm text-secondary">{text}</p>
      ) : (
        <AuthHeading icon={Users01} title={t('invitation.title')}>
          {text}
        </AuthHeading>
      )}
      {state === 'error' && <FormAlert>{t('team.errors.generic')}</FormAlert>}
      <div className={compact ? 'flex gap-3' : 'flex flex-col gap-3'}>
        <Button size={compact ? 'sm' : 'lg'} isLoading={busy} showTextWhileLoading onPress={() => void respond(true)}>
          {t('invitation.accept')}
        </Button>
        <Button size={compact ? 'sm' : 'lg'} color="secondary" isDisabled={busy} onPress={() => void respond(false)}>
          {t('invitation.decline')}
        </Button>
      </div>
    </div>
  );
}
