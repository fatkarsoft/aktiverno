'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { CatalogSettingsView } from '@/modules/catalog/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { useActivityAction } from './use-activity-action';

/** Organization-wide booking rules (Q-05): owners and managers (`activity:manage`) edit them. */
export function BookingSettingsForm({
  organizationId,
  initial,
  canManage,
}: {
  organizationId: string;
  initial: CatalogSettingsView;
  canManage: boolean;
}) {
  const t = useTranslations('activities.settings');
  const action = useActivityAction();
  const [saved, setSaved] = useState(false);
  const [booking, setBooking] = useState(String(initial.bookingCutoffMinutes));
  const [cancellation, setCancellation] = useState(String(initial.cancellationCutoffMinutes));
  const [policyTr, setPolicyTr] = useState(initial.cancellationPolicy?.tr ?? '');
  const [policyEn, setPolicyEn] = useState(initial.cancellationPolicy?.en ?? '');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const result = await action.run(() =>
      apiRequest('/api/v1/booking-settings', {
        method: 'PUT',
        headers: { 'x-organization-id': organizationId },
        body: {
          bookingCutoffMinutes: Number(booking),
          cancellationCutoffMinutes: Number(cancellation),
          cancellationPolicy:
            policyTr.trim() || policyEn.trim() ? { tr: policyTr.trim() || null, en: policyEn.trim() || null } : null,
        },
      }),
    );
    if (result) setSaved(true);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      {!canManage && <FormAlert tone="info">{t('readOnly')}</FormAlert>}
      {action.error && <FormAlert>{action.error}</FormAlert>}
      {saved && <FormAlert tone="info">{t('saved')}</FormAlert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label={t('bookingCutoff')}
          type="number"
          value={booking}
          onChange={setBooking}
          isDisabled={!canManage}
          isRequired
          hideRequiredIndicator
        />
        <Input
          label={t('cancellationCutoff')}
          type="number"
          value={cancellation}
          onChange={setCancellation}
          isDisabled={!canManage}
          isRequired
          hideRequiredIndicator
        />
        <Input label={t('policyTr')} value={policyTr} onChange={setPolicyTr} isDisabled={!canManage} maxLength={4000} />
        <Input label={t('policyEn')} value={policyEn} onChange={setPolicyEn} isDisabled={!canManage} maxLength={4000} />
      </div>
      {canManage && (
        <div className="flex justify-end">
          <Button type="submit" size="md" isLoading={action.busy} showTextWhileLoading>
            {t('save')}
          </Button>
        </div>
      )}
    </form>
  );
}
