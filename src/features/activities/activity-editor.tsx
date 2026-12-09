'use client';

import { ArrowLeft, CalendarDate, CheckCircle, Plus, Trash01 } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent, type ReactNode } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { ActivityView, OpeningHours, PriceTableView, RequirementMode } from '@/modules/catalog/contracts/views';
import type { ActivityDetail, PoolView } from '@/modules/reservations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { Checkbox } from '@/ui/components/base/checkbox/checkbox';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { PricesForm } from './prices-form';
import { RentalCheck } from './rental-check';
import { useActivityAction } from './use-activity-action';

const num = (value: string) => (value.trim() === '' ? null : Number(value));
const str = (value: number | null | undefined) => (value == null ? '' : String(value));

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-md font-semibold text-primary">{title}</h2>
        {hint && <p className="text-sm text-tertiary">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Activity editor: details, timing, capacity, policies, participant types, resources and sale status (ADR-0011). */
export function ActivityEditor({
  organizationId,
  detail,
  pools,
  defaults,
  prices,
  canManage,
  canManagePrices,
}: {
  organizationId: string;
  detail: ActivityDetail;
  pools: PoolView[];
  defaults: { bookingCutoffMinutes: number; cancellationCutoffMinutes: number };
  prices: PriceTableView;
  canManage: boolean;
  canManagePrices: boolean;
}) {
  const t = useTranslations('activities');
  const headers = { 'x-organization-id': organizationId };
  const a = detail.activity;
  const url = `/api/v1/activities/${a.id}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Button color="link-gray" size="sm" href="/activities" iconLeading={ArrowLeft} className="self-start">
          {t('editor.back')}
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-display-xs font-semibold text-primary">{a.name || '—'}</h1>
          <Badge color={a.status === 'ACTIVE' ? 'success' : 'gray'} size="md">
            {t(`status.${a.status}`)}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-tertiary">
            {a.type} · {t(`mode.${a.bookingMode}`)} · {t(`unit.${a.bookingUnit}`)}
          </p>
          {a.bookingMode === 'SESSION' && (
            <Button size="sm" color="secondary" iconLeading={CalendarDate} href={`/activities/${a.id}/sessions`}>
              {t('sessions.open')}
            </Button>
          )}
        </div>
      </div>
      {/* Wide screens: settings on the left; status, checks and resources on the right (owner request 2026-12-09).
          The side column comes first in the DOM so narrow screens show the status panel on top. */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(360px,440px)] 2xl:grid-cols-[minmax(0,1fr)_520px]">
        <aside className="flex min-w-0 flex-col gap-6 xl:col-start-2 xl:row-start-1">
          <StatusPanel url={url} headers={headers} activity={a} readiness={detail.readiness} canManage={canManage} />
          {a.bookingMode === 'RENTAL' && <RentalCheck activityId={a.id} unit={a.bookingUnit} />}
          <RequirementsForm
            url={url}
            headers={headers}
            activity={a}
            detail={detail}
            pools={pools}
            canManage={canManage}
          />
        </aside>
        <div className="flex min-w-0 flex-col gap-6 xl:col-start-1 xl:row-start-1">
          <DetailsForm url={url} headers={headers} activity={a} defaults={defaults} canManage={canManage} />
          {a.bookingUnit === 'PARTICIPANT' && (
            <CategoriesForm url={url} headers={headers} activity={a} canManage={canManage} />
          )}
          <PricesForm
            // remount when categories change: price columns follow the category codes
            key={a.categories.map((c) => c.code).join('|')}
            url={url}
            headers={headers}
            activity={a}
            table={prices}
            canManage={canManagePrices}
          />
        </div>
      </div>
    </div>
  );
}

type FormProps = { url: string; headers: Record<string, string>; activity: ActivityView; canManage: boolean };

function StatusPanel({
  url,
  headers,
  activity,
  readiness,
  canManage,
}: FormProps & { readiness: ActivityDetail['readiness'] }) {
  const t = useTranslations('activities.readiness');
  const action = useActivityAction();
  const set = (status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED') =>
    action.run(() => apiRequest(`${url}/status`, { method: 'POST', body: { status }, headers }));
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-secondary bg-secondary_subtle p-4 md:p-6">
      {action.error && <FormAlert>{action.error}</FormAlert>}
      {readiness.length === 0 ? (
        <p className="flex items-center gap-2 text-sm font-medium text-success-primary">
          <CheckCircle className="size-5" aria-hidden="true" /> {t('ready')}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-primary">{t('title')}</p>
          <ul className="list-disc pl-5 text-sm text-secondary">
            {readiness.map((issue) => (
              <li key={issue}>{t(`issues.${issue}`)}</li>
            ))}
          </ul>
        </div>
      )}
      {canManage && (
        <div className="flex flex-wrap gap-3">
          {activity.status === 'DRAFT' && (
            <>
              <Button
                size="md"
                isDisabled={readiness.length > 0}
                isLoading={action.busy}
                onPress={() => void set('ACTIVE')}
              >
                {t('activate')}
              </Button>
              <Button size="md" color="secondary" isDisabled={action.busy} onPress={() => void set('ARCHIVED')}>
                {t('archive')}
              </Button>
            </>
          )}
          {activity.status === 'ACTIVE' && (
            <Button size="md" color="secondary" isLoading={action.busy} onPress={() => void set('DRAFT')}>
              {t('deactivate')}
            </Button>
          )}
          {activity.status === 'ARCHIVED' && (
            <Button size="md" color="secondary" isLoading={action.busy} onPress={() => void set('DRAFT')}>
              {t('restore')}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

function DetailsForm({
  url,
  headers,
  activity: a,
  defaults,
  canManage,
}: FormProps & { defaults: { bookingCutoffMinutes: number; cancellationCutoffMinutes: number } }) {
  const t = useTranslations('activities');
  const action = useActivityAction();
  const [saved, setSaved] = useState(false);
  const [v, setV] = useState({
    type: a.type,
    name: a.name,
    description: a.description ?? '',
    meetingPoint: a.meetingPoint ?? '',
    requirements: a.requirements ?? '',
    duration: str(a.durationMinutes),
    preparation: str(a.preparationMinutes),
    buffer: str(a.bufferMinutes),
    rentalMin: str(a.rentalMinMinutes),
    rentalMax: str(a.rentalMaxMinutes),
    rentalStep: str(a.rentalStepMinutes),
    sessionCapacity: str(a.sessionCapacity),
    minParticipants: str(a.minParticipants),
    maxParticipants: str(a.maxParticipantsPerBooking),
    maxPerResource: str(a.maxParticipantsPerResource),
    bookingCutoff: str(a.bookingCutoffMinutes),
    cancellationCutoff: str(a.cancellationCutoffMinutes),
    confirmation: a.confirmationMode,
    policy: a.cancellationPolicy ?? '',
    fee: str(a.cancellationFeePercent),
  });
  const [hours, setHours] = useState<OpeningHours>(a.openingHours ?? []);
  const field = (key: keyof typeof v) => ({
    value: String(v[key]),
    onChange: (value: string) => {
      setSaved(false);
      action.clearError();
      setV((current) => ({ ...current, [key]: value }));
    },
    isDisabled: !canManage,
  });
  // Several opening ranges per weekday are allowed (e.g. 09:00–12:00 and 14:00–18:00); the server rejects overlaps.
  const rangesOf = (weekday: number) =>
    hours.map((slot, index) => ({ ...slot, index })).filter((slot) => slot.weekday === weekday);
  const changeHours = (next: (current: OpeningHours) => OpeningHours) => {
    setSaved(false);
    action.clearError();
    setHours(next); // order is kept while editing (focus stays on the edited range); sorted when saving
  };
  const setDayOpen = (weekday: number, open: boolean) =>
    changeHours((current) => [
      ...current.filter((h) => h.weekday !== weekday),
      ...(open ? [{ weekday, open: '09:00', close: '18:00' }] : []),
    ]);
  const addRange = (weekday: number) =>
    changeHours((current) => [...current, { weekday, open: '19:00', close: '22:00' }]);
  const updateRange = (index: number, patch: { open?: string; close?: string }) =>
    changeHours((current) => current.map((slot, i) => (i === index ? { ...slot, ...patch } : slot)));
  const removeRange = (index: number) => changeHours((current) => current.filter((_, i) => i !== index));

  const text = (value: string) => value.trim() || null;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const body: Record<string, unknown> = {
      type: v.type.trim(),
      name: v.name.trim(),
      description: text(v.description),
      meetingPoint: v.meetingPoint.trim() || null,
      requirements: text(v.requirements),
      preparationMinutes: num(v.preparation) ?? 0,
      bufferMinutes: num(v.buffer) ?? 0,
      minParticipants: num(v.minParticipants),
      maxParticipantsPerBooking: num(v.maxParticipants),
      bookingCutoffMinutes: num(v.bookingCutoff),
      cancellationCutoffMinutes: num(v.cancellationCutoff),
      confirmationMode: v.confirmation,
      cancellationPolicy: text(v.policy),
      cancellationFeePercent: num(v.fee),
    };
    if (a.bookingMode === 'SESSION') {
      body.durationMinutes = num(v.duration);
      if (a.bookingUnit === 'PARTICIPANT') body.sessionCapacity = num(v.sessionCapacity);
    } else {
      Object.assign(body, {
        rentalMinMinutes: num(v.rentalMin),
        rentalMaxMinutes: num(v.rentalMax),
        rentalStepMinutes: num(v.rentalStep),
        openingHours: [...hours].sort((x, y) => x.weekday - y.weekday || x.open.localeCompare(y.open)),
      });
    }
    if (a.bookingUnit === 'RESOURCE') body.maxParticipantsPerResource = num(v.maxPerResource);
    if (await action.run(() => apiRequest(url, { method: 'PATCH', body, headers }))) setSaved(true);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <Section title={t('editor.general')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('create.type')} {...field('type')} isRequired hideRequiredIndicator maxLength={60} />
          <Input label={t('create.name')} {...field('name')} isRequired hideRequiredIndicator maxLength={120} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('editor.description')} {...field('description')} maxLength={4000} />
          <Input label={t('editor.requirements')} {...field('requirements')} maxLength={2000} />
        </div>
        <Input label={t('editor.meetingPoint')} {...field('meetingPoint')} maxLength={500} />
      </Section>

      <Section title={t('editor.timing')} hint={t(`modeHint.${a.bookingMode}`)}>
        <div className="grid gap-4 sm:grid-cols-3">
          {a.bookingMode === 'SESSION' && <Input label={t('editor.duration')} type="number" {...field('duration')} />}
          {a.bookingMode === 'RENTAL' && (
            <>
              <Input label={t('editor.rentalMin')} type="number" {...field('rentalMin')} />
              <Input label={t('editor.rentalMax')} type="number" {...field('rentalMax')} />
              <Input
                label={t('editor.rentalStep')}
                type="number"
                hint={t('editor.rentalStepHint')}
                {...field('rentalStep')}
              />
            </>
          )}
          <Input
            label={t('editor.preparation')}
            type="number"
            hint={t('editor.preparationHint')}
            {...field('preparation')}
          />
          <Input label={t('editor.buffer')} type="number" hint={t('editor.bufferHint')} {...field('buffer')} />
        </div>
        {a.bookingMode === 'RENTAL' && (
          <div className="flex flex-col gap-3">
            <span className="text-sm font-medium text-secondary">{t('editor.openingHours')}</span>
            {[1, 2, 3, 4, 5, 6, 7].map((weekday) => {
              const ranges = rangesOf(weekday);
              return (
                <div key={weekday} className="grid grid-cols-[8rem_auto_1fr] items-start gap-3">
                  <span className="pt-2.5 text-sm text-secondary">{t(`weekdays.${weekday}` as 'weekdays.1')}</span>
                  <div className="pt-2.5">
                    <Checkbox
                      aria-label={t('editor.closed')}
                      label={ranges.length > 0 ? '' : t('editor.closed')}
                      isSelected={ranges.length > 0}
                      isDisabled={!canManage}
                      onChange={(on) => setDayOpen(weekday, on)}
                    />
                  </div>
                  {ranges.length > 0 && (
                    <div className="flex flex-col gap-2">
                      {ranges.map((slot) => (
                        <div key={slot.index} className="grid grid-cols-[1fr_1fr_auto] items-center gap-3">
                          <Input
                            aria-label={t('editor.open')}
                            type="time"
                            value={slot.open}
                            isDisabled={!canManage}
                            onChange={(open) => updateRange(slot.index, { open })}
                          />
                          <Input
                            aria-label={t('editor.close')}
                            type="time"
                            value={slot.close}
                            isDisabled={!canManage}
                            onChange={(close) => updateRange(slot.index, { close })}
                          />
                          {canManage && ranges.length > 1 ? (
                            <Button
                              color="tertiary"
                              size="md"
                              iconLeading={Trash01}
                              aria-label={t('editor.removeRange')}
                              onPress={() => removeRange(slot.index)}
                            />
                          ) : (
                            <span className="w-10" />
                          )}
                        </div>
                      ))}
                      {canManage && (
                        <div>
                          <Button size="sm" color="link-gray" iconLeading={Plus} onPress={() => addRange(weekday)}>
                            {t('editor.addRange')}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Section title={t('editor.capacity')} hint={t(`unitHint.${a.bookingUnit}`)}>
        <div className="grid gap-4 sm:grid-cols-3">
          {a.bookingMode === 'SESSION' && a.bookingUnit === 'PARTICIPANT' && (
            <Input
              label={t('editor.sessionCapacity')}
              type="number"
              hint={t('editor.sessionCapacityHint')}
              {...field('sessionCapacity')}
            />
          )}
          <Input label={t('editor.minParticipants')} type="number" {...field('minParticipants')} />
          <Input label={t('editor.maxParticipants')} type="number" {...field('maxParticipants')} />
          {a.bookingUnit === 'RESOURCE' && (
            <Input label={t('editor.maxPerResource')} type="number" {...field('maxPerResource')} />
          )}
        </div>
      </Section>

      <Section title={t('editor.policies')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={t('editor.bookingCutoff')}
            type="number"
            hint={t('editor.defaultHint', { minutes: defaults.bookingCutoffMinutes })}
            {...field('bookingCutoff')}
          />
          <Input
            label={t('editor.cancellationCutoff')}
            type="number"
            hint={t('editor.defaultHint', { minutes: defaults.cancellationCutoffMinutes })}
            {...field('cancellationCutoff')}
          />
          <NativeSelect
            label={t('editor.confirmation')}
            value={v.confirmation}
            disabled={!canManage}
            onChange={(event) =>
              setV((current) => ({ ...current, confirmation: event.target.value as 'AUTO' | 'MANUAL' }))
            }
            options={(['AUTO', 'MANUAL'] as const).map((value) => ({
              value,
              label: t(`editor.confirmationModes.${value}`),
            }))}
          />
          <Input label={t('editor.fee')} type="number" {...field('fee')} />
          <Input label={t('editor.policy')} {...field('policy')} maxLength={4000} />
        </div>
      </Section>

      {action.error && <FormAlert>{action.error}</FormAlert>}
      {saved && <FormAlert tone="info">{t('editor.saved')}</FormAlert>}
      {canManage && (
        <div className="flex justify-end">
          <Button type="submit" size="lg" isLoading={action.busy} showTextWhileLoading>
            {t('editor.save')}
          </Button>
        </div>
      )}
    </form>
  );
}

function CategoriesForm({ url, headers, activity, canManage }: FormProps) {
  const t = useTranslations('activities.categories');
  const action = useActivityAction();
  const [rows, setRows] = useState(
    activity.categories.map((c) => ({
      code: c.code,
      name: c.name,
      weight: String(c.capacityWeight),
      minAge: str(c.minAge),
      maxAge: str(c.maxAge),
    })),
  );
  const update = (index: number, key: keyof (typeof rows)[number], value: string) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, [key]: key === 'code' ? value.toUpperCase() : value } : row)),
    );
  const save = () =>
    action.run(() =>
      apiRequest(`${url}/participant-categories`, {
        method: 'PUT',
        headers,
        body: {
          categories: rows.map((r) => ({
            code: r.code.trim(),
            name: r.name.trim(),
            capacityWeight: Number(r.weight),
            minAge: num(r.minAge),
            maxAge: num(r.maxAge),
          })),
        },
      }),
    );
  return (
    <Section title={t('title')} hint={t('hint')}>
      {action.error && <FormAlert>{action.error}</FormAlert>}
      {rows.map((row, index) => (
        <div key={index} className="grid items-end gap-3 sm:grid-cols-[7rem_1fr_5rem_5rem_5rem_auto]">
          <Input
            label={t('code')}
            value={row.code}
            onChange={(value) => update(index, 'code', value)}
            isDisabled={!canManage}
            maxLength={20}
          />
          <Input
            label={t('name')}
            value={row.name}
            onChange={(value) => update(index, 'name', value)}
            isDisabled={!canManage}
          />
          <Input
            label={t('weight')}
            type="number"
            value={row.weight}
            onChange={(value) => update(index, 'weight', value)}
            isDisabled={!canManage}
          />
          <Input
            label={t('minAge')}
            type="number"
            value={row.minAge}
            onChange={(value) => update(index, 'minAge', value)}
            isDisabled={!canManage}
          />
          <Input
            label={t('maxAge')}
            type="number"
            value={row.maxAge}
            onChange={(value) => update(index, 'maxAge', value)}
            isDisabled={!canManage}
          />
          {canManage && (
            <Button
              color="tertiary"
              size="md"
              iconLeading={Trash01}
              aria-label={t('remove')}
              onPress={() => setRows((current) => current.filter((_, i) => i !== index))}
            />
          )}
        </div>
      ))}
      {canManage && (
        <div className="flex justify-between gap-3">
          <Button
            color="secondary"
            size="md"
            iconLeading={Plus}
            onPress={() =>
              setRows((current) => [...current, { code: '', name: '', weight: '1', minAge: '', maxAge: '' }])
            }
          >
            {t('add')}
          </Button>
          <Button size="md" isLoading={action.busy} showTextWhileLoading onPress={() => void save()}>
            {t('save')}
          </Button>
        </div>
      )}
    </Section>
  );
}

function RequirementsForm({
  url,
  headers,
  activity,
  detail,
  pools,
  canManage,
}: FormProps & { detail: ActivityDetail; pools: PoolView[] }) {
  const t = useTranslations('activities.requirements');
  const action = useActivityAction();
  const allowed: RequirementMode[] =
    activity.bookingUnit === 'RESOURCE' ? ['PER_UNIT', 'PER_BOOKING'] : ['PER_PARTICIPANT', 'PER_GROUP', 'PER_BOOKING'];
  const usable = pools.filter((p) => !p.archived || detail.requirements.some((r) => r.poolId === p.id));
  const [rows, setRows] = useState(
    detail.requirements.map((r) => ({
      poolId: r.poolId,
      mode: r.mode,
      quantity: String(r.quantity),
      groupSize: str(r.groupSize),
    })),
  );
  const update = (index: number, key: keyof (typeof rows)[number], value: string) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  const save = () =>
    action.run(() =>
      apiRequest(`${url}/resource-requirements`, {
        method: 'PUT',
        headers,
        body: {
          requirements: rows.map((r) => ({
            poolId: r.poolId,
            mode: r.mode,
            quantity: Number(r.quantity),
            groupSize: r.mode === 'PER_GROUP' ? num(r.groupSize) : null,
          })),
        },
      }),
    );
  return (
    <Section title={t('title')} hint={activity.bookingUnit === 'RESOURCE' ? t('hintResource') : t('hintParticipant')}>
      {action.error && <FormAlert>{action.error}</FormAlert>}
      {usable.length === 0 ? (
        <FormAlert tone="info">{t('noPools')}</FormAlert>
      ) : (
        <>
          {rows.map((row, index) => (
            <div key={index} className="grid items-end gap-3 sm:grid-cols-[1fr_14rem_6rem_7rem_auto]">
              <NativeSelect
                label={t('pool')}
                value={row.poolId}
                disabled={!canManage}
                onChange={(event) => update(index, 'poolId', event.target.value)}
                options={usable.map((p) => ({
                  value: p.id,
                  label: p.archived ? `${p.name} — ${t('archivedPool')}` : `${p.name} (${p.quantity})`,
                }))}
              />
              <NativeSelect
                label={t('mode')}
                value={row.mode}
                disabled={!canManage}
                onChange={(event) => update(index, 'mode', event.target.value)}
                options={allowed.map((mode) => ({ value: mode, label: t(`modes.${mode}`) }))}
              />
              <Input
                label={t('quantity')}
                type="number"
                value={row.quantity}
                onChange={(value) => update(index, 'quantity', value)}
                isDisabled={!canManage}
              />
              {row.mode === 'PER_GROUP' ? (
                <Input
                  label={t('groupSize')}
                  type="number"
                  value={row.groupSize}
                  onChange={(value) => update(index, 'groupSize', value)}
                  isDisabled={!canManage}
                />
              ) : (
                <span />
              )}
              {canManage && (
                <Button
                  color="tertiary"
                  size="md"
                  iconLeading={Trash01}
                  aria-label={t('remove')}
                  onPress={() => setRows((current) => current.filter((_, i) => i !== index))}
                />
              )}
            </div>
          ))}
          {canManage && (
            <div className="flex justify-between gap-3">
              <Button
                color="secondary"
                size="md"
                iconLeading={Plus}
                onPress={() =>
                  setRows((current) => [
                    ...current,
                    { poolId: usable[0]?.id ?? '', mode: allowed[0] ?? 'PER_BOOKING', quantity: '1', groupSize: '2' },
                  ])
                }
              >
                {t('add')}
              </Button>
              <Button size="md" isLoading={action.busy} showTextWhileLoading onPress={() => void save()}>
                {t('save')}
              </Button>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
