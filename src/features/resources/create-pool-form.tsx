'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { PoolView } from '@/modules/reservations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Checkbox } from '@/ui/components/base/checkbox/checkbox';
import { Input } from '@/ui/components/base/input/input';
import { useResourceAction } from './use-action';

export function CreatePoolForm({ organizationId }: { organizationId: string }) {
  const t = useTranslations('resources.create');
  const router = useRouter();
  const action = useResourceAction();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [tracksUnits, setTracksUnits] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const pool = await action.run(() =>
      apiRequest<PoolView>('/api/v1/resource-pools', {
        method: 'POST',
        body: { name: name.trim(), kind: kind.trim(), quantity: tracksUnits ? 0 : Number(quantity), tracksUnits },
        headers: { 'x-organization-id': organizationId },
      }),
    );
    if (pool) router.push(`/resources/${pool.id}`);
  };

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6"
    >
      <h2 className="text-md font-semibold text-primary">{t('title')}</h2>
      {action.error && <FormAlert>{action.error}</FormAlert>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          label={t('name')}
          placeholder={t('namePlaceholder')}
          value={name}
          onChange={(v) => (action.clearError(), setName(v))}
          isRequired
          hideRequiredIndicator
          maxLength={100}
        />
        <Input
          label={t('kind')}
          placeholder={t('kindPlaceholder')}
          value={kind}
          onChange={(v) => (action.clearError(), setKind(v))}
          isRequired
          hideRequiredIndicator
          maxLength={60}
        />
        <Input
          label={t('quantity')}
          type="number"
          inputMode="numeric"
          value={tracksUnits ? '0' : quantity}
          onChange={setQuantity}
          isDisabled={tracksUnits}
          isRequired
          hideRequiredIndicator
        />
      </div>
      <Checkbox
        size="md"
        label={t('tracksUnits')}
        hint={t('tracksUnitsHint')}
        isSelected={tracksUnits}
        onChange={setTracksUnits}
      />
      <div className="flex justify-end">
        <Button type="submit" size="md" isLoading={action.busy} showTextWhileLoading>
          {t('submit')}
        </Button>
      </div>
    </form>
  );
}
