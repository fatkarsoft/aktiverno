'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { ActivityView, BookingMode, BookingUnit } from '@/modules/catalog/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { RadioButton, RadioGroup } from '@/ui/components/base/radio-buttons/radio-buttons';
import { useActivityAction } from './use-activity-action';

export function CreateActivityForm({ organizationId }: { organizationId: string }) {
  const t = useTranslations('activities');
  const router = useRouter();
  const action = useActivityAction();
  const [type, setType] = useState('');
  const [nameTr, setNameTr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [mode, setMode] = useState<BookingMode>('SESSION');
  const [unit, setUnit] = useState<BookingUnit>('PARTICIPANT');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const created = await action.run(() =>
      apiRequest<ActivityView>('/api/v1/activities', {
        method: 'POST',
        body: {
          type: type.trim(),
          name: { tr: nameTr.trim() || null, en: nameEn.trim() || null },
          bookingMode: mode,
          bookingUnit: unit,
        },
        headers: { 'x-organization-id': organizationId },
      }),
    );
    if (created) router.push(`/activities/${created.id}`);
  };

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-5 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6"
    >
      <h2 className="text-md font-semibold text-primary">{t('create.title')}</h2>
      {action.error && <FormAlert>{action.error}</FormAlert>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          label={t('create.type')}
          placeholder={t('create.typePlaceholder')}
          value={type}
          onChange={setType}
          isRequired
          hideRequiredIndicator
          maxLength={60}
        />
        <Input
          label={t('create.nameTr')}
          value={nameTr}
          onChange={setNameTr}
          isRequired={!nameEn}
          hideRequiredIndicator
          maxLength={120}
        />
        <Input label={t('create.nameEn')} value={nameEn} onChange={setNameEn} maxLength={120} />
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="flex flex-col gap-3">
          <span className="text-sm font-medium text-secondary">{t('create.mode')}</span>
          <RadioGroup aria-label={t('create.mode')} value={mode} onChange={(v) => setMode(v as BookingMode)} size="md">
            {(['SESSION', 'RENTAL'] as const).map((value) => (
              <RadioButton key={value} value={value} label={t(`mode.${value}`)} hint={t(`modeHint.${value}`)} />
            ))}
          </RadioGroup>
        </div>
        <div className="flex flex-col gap-3">
          <span className="text-sm font-medium text-secondary">{t('create.unit')}</span>
          <RadioGroup aria-label={t('create.unit')} value={unit} onChange={(v) => setUnit(v as BookingUnit)} size="md">
            {(['PARTICIPANT', 'RESOURCE'] as const).map((value) => (
              <RadioButton key={value} value={value} label={t(`unit.${value}`)} hint={t(`unitHint.${value}`)} />
            ))}
          </RadioGroup>
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="submit" size="md" isLoading={action.busy} showTextWhileLoading>
          {t('create.submit')}
        </Button>
      </div>
    </form>
  );
}
