'use client';

import { ArrowLeft } from '@untitledui/icons';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { PoolView, UnavailabilityView, UnitView } from '@/modules/reservations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { useResourceAction } from './use-action';

type Can = { manage: boolean; unavailability: boolean };

/** Pool settings, units and unavailable periods. Writes carry the organization shown (412 if another tab switched). */
export function PoolDetail({
  organizationId,
  timeZone,
  pool,
  units,
  unavailability,
  can,
}: {
  organizationId: string;
  timeZone: string;
  pool: PoolView;
  units: UnitView[];
  unavailability: UnavailabilityView[];
  can: Can;
}) {
  const t = useTranslations('resources');
  const format = useFormatter();
  const headers = { 'x-organization-id': organizationId };
  const settings = useResourceAction();
  const unitAction = useResourceAction();
  const windowAction = useResourceAction();
  const [saved, setSaved] = useState(false);

  const [name, setName] = useState(pool.name);
  const [kind, setKind] = useState(pool.kind);
  const [quantity, setQuantity] = useState(String(pool.quantity));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const body: Record<string, unknown> = { name: name.trim(), kind: kind.trim() };
    if (!pool.tracksUnits) body.quantity = Number(quantity);
    if (await settings.run(() => apiRequest(`/api/v1/resource-pools/${pool.id}`, { method: 'PATCH', body, headers })))
      setSaved(true);
  };
  const archive = (archived: boolean) =>
    settings.run(() =>
      apiRequest(`/api/v1/resource-pools/${pool.id}`, { method: 'PATCH', body: { archived }, headers }),
    );

  const [unitCode, setUnitCode] = useState('');
  const [unitName, setUnitName] = useState('');
  const addUnit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const created = await unitAction.run(() =>
      apiRequest(`/api/v1/resource-pools/${pool.id}/units`, {
        method: 'POST',
        body: { code: unitCode.trim(), name: unitName.trim() || null },
        headers,
      }),
    );
    if (created) {
      setUnitCode('');
      setUnitName('');
    }
  };
  const setUnitStatus = (unit: UnitView, status: 'ACTIVE' | 'RETIRED') =>
    unitAction.run(() =>
      apiRequest(`/api/v1/resource-units/${unit.id}`, { method: 'PATCH', body: { status }, headers }),
    );

  const activeUnits = units.filter((u) => u.status === 'ACTIVE');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [windowQuantity, setWindowQuantity] = useState('1');
  const [selectedUnitId, setUnitId] = useState('');
  // A unit retired after being selected is no longer offered: fall back to "no specific unit".
  const unitId = activeUnits.some((u) => u.id === selectedUnitId) ? selectedUnitId : '';
  const [reason, setReason] = useState<'MAINTENANCE' | 'BREAKDOWN' | 'OTHER'>('MAINTENANCE');
  const [note, setNote] = useState('');
  const addWindow = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const created = await windowAction.run(() =>
      apiRequest('/api/v1/resource-unavailabilities', {
        method: 'POST',
        body: {
          poolId: pool.id,
          unitId: unitId || null,
          quantity: unitId ? undefined : Number(windowQuantity),
          startsAt: start,
          endsAt: end,
          reason,
          note: note.trim() || null,
        },
        headers,
      }),
    );
    if (created) setNote('');
  };
  const deleteWindow = (id: string) =>
    windowAction.run(() => apiRequest(`/api/v1/resource-unavailabilities/${id}`, { method: 'DELETE', headers }));

  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short', timeZone });

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Button color="link-gray" size="sm" href="/resources" iconLeading={ArrowLeft} className="self-start">
          {t('detail.back')}
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-display-xs font-semibold text-primary">{pool.name}</h1>
          {pool.archived && (
            <Badge color="gray" size="md">
              {t('archived')}
            </Badge>
          )}
        </div>
      </div>

      {/* Wide screens: pool and units on the left, unavailability windows on the right (owner request 2026-12-09). */}
      <div className="grid items-start gap-8 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-8">
          <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
            {settings.error && <FormAlert>{settings.error}</FormAlert>}
            {saved && <FormAlert tone="info">{t('detail.saved')}</FormAlert>}
            <form onSubmit={save} className="flex flex-col gap-4">
              <fieldset disabled={!can.manage} className="grid gap-4 sm:grid-cols-3">
                <Input
                  label={t('create.name')}
                  value={name}
                  onChange={setName}
                  isRequired
                  hideRequiredIndicator
                  isDisabled={!can.manage}
                  maxLength={100}
                />
                <Input
                  label={t('create.kind')}
                  value={kind}
                  onChange={setKind}
                  isRequired
                  hideRequiredIndicator
                  isDisabled={!can.manage}
                  maxLength={60}
                />
                <Input
                  label={t('create.quantity')}
                  type="number"
                  // tracked pools show the current quantity from the server (it changes with units)
                  value={pool.tracksUnits ? String(pool.quantity) : quantity}
                  onChange={setQuantity}
                  isDisabled={!can.manage || pool.tracksUnits}
                  hint={pool.tracksUnits ? t('detail.quantityFromUnits') : undefined}
                />
              </fieldset>
              {can.manage && (
                <div className="flex justify-end gap-3">
                  <Button
                    color="secondary"
                    size="md"
                    isDisabled={settings.busy}
                    onPress={() => void archive(!pool.archived)}
                  >
                    {pool.archived ? t('detail.unarchive') : t('detail.archive')}
                  </Button>
                  <Button type="submit" size="md" isLoading={settings.busy} showTextWhileLoading>
                    {t('detail.save')}
                  </Button>
                </div>
              )}
            </form>
          </section>

          {pool.tracksUnits && (
            <section className="flex flex-col gap-4">
              <h2 className="text-md font-semibold text-primary">{t('units.title')}</h2>
              {unitAction.error && <FormAlert>{unitAction.error}</FormAlert>}
              {units.length === 0 ? (
                <p className="text-sm text-tertiary">{t('units.empty')}</p>
              ) : (
                <ul className="divide-y divide-secondary overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
                  {units.map((unit) => (
                    <li key={unit.id} className="flex items-center justify-between gap-3 px-4 py-3 md:px-6">
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <strong className="truncate text-primary">{unit.code}</strong>
                        {unit.name && <span className="truncate text-tertiary">{unit.name}</span>}
                        {unit.status === 'RETIRED' && (
                          <Badge color="gray" size="sm">
                            {t('units.retired')}
                          </Badge>
                        )}
                      </span>
                      {can.manage && (
                        <Button
                          size="sm"
                          color="tertiary"
                          isDisabled={unitAction.busy}
                          onPress={() => void setUnitStatus(unit, unit.status === 'ACTIVE' ? 'RETIRED' : 'ACTIVE')}
                        >
                          {unit.status === 'ACTIVE' ? t('units.retire') : t('units.reactivate')}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {can.manage && (
                <form onSubmit={addUnit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <Input
                    className="flex-1"
                    label={t('units.code')}
                    value={unitCode}
                    onChange={setUnitCode}
                    isRequired
                    hideRequiredIndicator
                    maxLength={40}
                  />
                  <Input
                    className="flex-1"
                    label={t('units.name')}
                    value={unitName}
                    onChange={setUnitName}
                    maxLength={100}
                  />
                  <Button type="submit" size="md" isLoading={unitAction.busy} showTextWhileLoading>
                    {t('units.add')}
                  </Button>
                </form>
              )}
            </section>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          <section className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-md font-semibold text-primary">{t('unavailability.title')}</h2>
              <p className="text-sm text-tertiary">{t('unavailability.subtitle', { timeZone })}</p>
            </div>
            {windowAction.error && <FormAlert>{windowAction.error}</FormAlert>}
            {unavailability.length === 0 ? (
              <p className="text-sm text-tertiary">{t('unavailability.empty')}</p>
            ) : (
              <ul className="divide-y divide-secondary overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
                {unavailability.map((window) => (
                  <li
                    key={window.id}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between md:px-6"
                  >
                    <div className="flex min-w-0 flex-col text-sm">
                      <span className="font-semibold text-primary">
                        {when(window.startsAt)} – {when(window.endsAt)}
                      </span>
                      <span className="text-tertiary">
                        {t(`unavailability.reasons.${window.reason}`)} · {window.unitCode ?? `${window.quantity} ×`}
                        {window.note ? ` · ${window.note}` : ''}
                      </span>
                    </div>
                    {can.unavailability && (
                      <Button
                        size="sm"
                        color="tertiary"
                        isDisabled={windowAction.busy}
                        onPress={() => void deleteWindow(window.id)}
                      >
                        {t('unavailability.delete')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {can.unavailability && !pool.archived && (
              <form
                onSubmit={addWindow}
                className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label={t('unavailability.start')}
                    type="datetime-local"
                    value={start}
                    onChange={setStart}
                    isRequired
                    hideRequiredIndicator
                  />
                  <Input
                    label={t('unavailability.end')}
                    type="datetime-local"
                    value={end}
                    onChange={setEnd}
                    isRequired
                    hideRequiredIndicator
                  />
                  {pool.tracksUnits && (
                    <NativeSelect
                      label={t('unavailability.unit')}
                      value={unitId}
                      onChange={(event) => setUnitId(event.target.value)}
                      options={[
                        { value: '', label: t('unavailability.anyUnit') },
                        ...activeUnits.map((u) => ({ value: u.id, label: u.code })),
                      ]}
                    />
                  )}
                  {!unitId && (
                    <Input
                      label={t('unavailability.quantity')}
                      type="number"
                      value={windowQuantity}
                      onChange={setWindowQuantity}
                      isRequired
                      hideRequiredIndicator
                    />
                  )}
                  <NativeSelect
                    label={t('unavailability.reason')}
                    value={reason}
                    onChange={(event) => setReason(event.target.value as typeof reason)}
                    options={(['MAINTENANCE', 'BREAKDOWN', 'OTHER'] as const).map((value) => ({
                      value,
                      label: t(`unavailability.reasons.${value}`),
                    }))}
                  />
                  <Input label={t('unavailability.note')} value={note} onChange={setNote} maxLength={500} />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="md" isLoading={windowAction.busy} showTextWhileLoading>
                    {t('unavailability.add')}
                  </Button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
