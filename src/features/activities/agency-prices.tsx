'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import { formatLira, parseLira } from '@/features/shared/money';
import type { AgencyPriceView } from '@/modules/catalog/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { useActivityAction } from './use-activity-action';

type Option = { id: string; name: string };

/** Largest price per vehicle (matches the API: 10 million TL). */
const MAX_PRICE_MINOR = 1_000_000_000;

/**
 * Price definitions ("Fiyat Tanım", FR-PRC-05): a default price per vehicle for an agency on an activity. It fills the
 * price when confirming that agency's request; it stays editable there. Owners and managers (`pricing:manage`) edit.
 */
export function AgencyPrices({
  organizationId,
  prices,
  agencies,
  activities,
  canManage,
}: {
  organizationId: string;
  prices: AgencyPriceView[];
  agencies: Option[];
  activities: Option[];
  canManage: boolean;
}) {
  const t = useTranslations('activities.prices');
  const action = useActivityAction();
  const [agencyId, setAgencyId] = useState('');
  const [activityId, setActivityId] = useState('');
  const [price, setPrice] = useState('');
  const [invalid, setInvalid] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const headers = { 'x-organization-id': organizationId };
  const existing = prices.find((p) => p.agencyId === agencyId && p.activityId === activityId);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const unitPriceMinor = parseLira(price);
    if (!agencyId || !activityId) return setInvalid(t('pick'));
    if (unitPriceMinor === null || !Number.isSafeInteger(unitPriceMinor) || unitPriceMinor > MAX_PRICE_MINOR) {
      return setInvalid(t('invalidPrice'));
    }
    setInvalid(null);
    const result = await action.run(() =>
      apiRequest('/api/v1/agency-prices', { method: 'PUT', headers, body: { agencyId, activityId, unitPriceMinor } }),
    );
    if (result) {
      setSaved(true);
      setPrice('');
    }
  };

  const edit = (p: AgencyPriceView) => {
    setAgencyId(p.agencyId);
    setActivityId(p.activityId);
    setPrice(formatLira(p.unitPriceMinor));
    setSaved(false);
  };

  const remove = (p: AgencyPriceView) =>
    action.run(() => apiRequest(`/api/v1/agency-prices/${p.id}`, { method: 'DELETE', headers }));

  return (
    <div className="flex flex-col gap-5">
      {!canManage && <FormAlert tone="info">{t('readOnly')}</FormAlert>}
      {(invalid ?? action.error) && <FormAlert>{invalid ?? action.error}</FormAlert>}
      {saved && <FormAlert tone="info">{t('saved')}</FormAlert>}
      {canManage &&
        (agencies.length === 0 || activities.length === 0 ? (
          <FormAlert tone="info">{agencies.length === 0 ? t('noAgencies') : t('noActivities')}</FormAlert>
        ) : (
          <form
            onSubmit={submit}
            className="grid gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end"
          >
            <NativeSelect
              label={t('agency')}
              value={agencyId}
              onChange={(e) => setAgencyId(e.target.value)}
              options={[{ label: t('choose'), value: '' }, ...agencies.map((a) => ({ label: a.name, value: a.id }))]}
            />
            <NativeSelect
              label={t('activity')}
              value={activityId}
              onChange={(e) => setActivityId(e.target.value)}
              options={[{ label: t('choose'), value: '' }, ...activities.map((a) => ({ label: a.name, value: a.id }))]}
            />
            <Input
              label={t('price')}
              inputMode="decimal"
              placeholder="0"
              value={price}
              onChange={setPrice}
              hint={existing ? t('current', { price: formatLira(existing.unitPriceMinor) }) : undefined}
            />
            <Button type="submit" size="md" isDisabled={action.busy} className={existing ? 'sm:mb-6' : undefined}>
              {existing ? t('update') : t('add')}
            </Button>
          </form>
        ))}
      {prices.length === 0 ? (
        <p className="rounded-xl border border-dashed border-secondary px-4 py-8 text-center text-sm text-tertiary">
          {t('empty')}
        </p>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-secondary bg-primary shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-secondary bg-secondary_subtle text-xs font-medium text-tertiary">
              <tr>
                <th className="px-4 py-3">{t('agency')}</th>
                <th className="px-4 py-3">{t('activity')}</th>
                <th className="px-4 py-3 text-right">{t('price')}</th>
                {canManage && <th className="px-4 py-3" aria-label={t('actions')} />}
              </tr>
            </thead>
            <tbody className="divide-y divide-secondary">
              {prices.map((p) => (
                <tr key={p.id} className="hover:bg-primary_hover">
                  <td className="px-4 py-3 font-medium text-primary">{p.agencyName}</td>
                  <td className="px-4 py-3 text-secondary">{p.activityName}</td>
                  <td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-primary tabular-nums">
                    {formatLira(p.unitPriceMinor)} TL
                  </td>
                  {canManage && (
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      <Button color="link-gray" size="sm" onClick={() => edit(p)}>
                        {t('edit')}
                      </Button>
                      <Button
                        color="link-destructive"
                        size="sm"
                        className="ml-4"
                        isDisabled={action.busy}
                        onClick={() => void remove(p)}
                      >
                        {t('remove')}
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
