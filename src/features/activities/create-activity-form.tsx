'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { ActivityView } from '@/modules/catalog/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { useActivityAction } from './use-activity-action';

export function CreateActivityForm({ organizationId }: { organizationId: string }) {
  const t = useTranslations('activities');
  const router = useRouter();
  const action = useActivityAction();
  const [type, setType] = useState('');
  const [name, setName] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const created = await action.run(() =>
      apiRequest<ActivityView>('/api/v1/activities', {
        method: 'POST',
        body: {
          type: type.trim(),
          name: name.trim(),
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
      <div className="grid gap-4 sm:grid-cols-2">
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
          label={t('create.name')}
          value={name}
          onChange={setName}
          isRequired
          hideRequiredIndicator
          maxLength={120}
        />
      </div>
      <p className="text-sm text-tertiary">{t('create.hint')}</p>
      <div className="flex justify-end">
        <Button type="submit" size="md" isLoading={action.busy} showTextWhileLoading>
          {t('create.submit')}
        </Button>
      </div>
    </form>
  );
}
