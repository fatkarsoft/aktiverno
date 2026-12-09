'use client';

import { ArrowLeft, CalendarDate, CheckCircle, Plus, Trash01 } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent, type ReactNode } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { ActivityView, OpeningHours } from '@/modules/catalog/contracts/views';
import type { ActivityDetail, PoolView } from '@/modules/reservations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { Checkbox } from '@/ui/components/base/checkbox/checkbox';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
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

/** Activity editor (ADR-0015): name, duration, opening hours, the resource pool it sells and its sale status. */
export function ActivityEditor({
  organizationId,
  detail,
  pools,
  canManage,
}: {
  organizationId: string;
  detail: ActivityDetail;
  pools: PoolView[];
  canManage: boolean;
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
            {a.type}
            {a.durationMinutes ? ` · ${t('durationLabel', { minutes: a.durationMinutes })}` : ''}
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
          <PoolForm url={url} headers={headers} activity={a} detail={detail} pools={pools} canManage={canManage} />
        </aside>
        <div className="flex min-w-0 flex-col gap-6 xl:col-start-1 xl:row-start-1">
          <DetailsForm url={url} headers={headers} activity={a} canManage={canManage} />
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

function DetailsForm({ url, headers, activity: a, canManage }: FormProps) {
  const t = useTranslations('activities');
  const action = useActivityAction();
  const [saved, setSaved] = useState(false);
  const [v, setV] = useState({
    type: a.type,
    name: a.name,
    description: a.description ?? '',
    duration: str(a.durationMinutes),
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

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const body = {
      type: v.type.trim(),
      name: v.name.trim(),
      description: v.description.trim() || null,
      durationMinutes: num(v.duration),
      openingHours: [...hours].sort((x, y) => x.weekday - y.weekday || x.open.localeCompare(y.open)),
    };
    if (await action.run(() => apiRequest(url, { method: 'PATCH', body, headers }))) setSaved(true);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <Section title={t('editor.general')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={t('create.type')} {...field('type')} isRequired hideRequiredIndicator maxLength={60} />
          <Input label={t('create.name')} {...field('name')} isRequired hideRequiredIndicator maxLength={120} />
        </div>
        <Input label={t('editor.description')} {...field('description')} maxLength={4000} />
      </Section>

      <Section title={t('editor.timing')} hint={t('editor.timingHint')}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label={t('editor.duration')} type="number" {...field('duration')} />
        </div>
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

/** The pool the activity sells (ADR-0015): one resource per booked unit, so only the pool is chosen. */
function PoolForm({
  url,
  headers,
  detail,
  pools,
  canManage,
}: FormProps & { detail: ActivityDetail; pools: PoolView[] }) {
  const t = useTranslations('activities.requirements');
  const action = useActivityAction();
  const current = detail.requirements.find((r) => r.mode === 'PER_UNIT')?.poolId ?? '';
  const usable = pools.filter((p) => !p.archived || p.id === current);
  const [poolId, setPoolId] = useState(current);
  const [saved, setSaved] = useState(false);
  const save = async () => {
    setSaved(false);
    const ok = await action.run(() =>
      apiRequest(`${url}/resource-requirements`, {
        method: 'PUT',
        headers,
        body: { requirements: poolId ? [{ poolId, mode: 'PER_UNIT', quantity: 1 }] : [] },
      }),
    );
    if (ok) setSaved(true);
  };
  return (
    <Section title={t('title')} hint={t('hint')}>
      {action.error && <FormAlert>{action.error}</FormAlert>}
      {saved && <FormAlert tone="info">{t('saved')}</FormAlert>}
      {usable.length === 0 ? (
        <FormAlert tone="info">{t('noPools')}</FormAlert>
      ) : (
        <>
          <NativeSelect
            label={t('pool')}
            value={poolId}
            disabled={!canManage}
            onChange={(event) => {
              setSaved(false);
              setPoolId(event.target.value);
            }}
            options={[
              { value: '', label: t('choose') },
              ...usable.map((p) => ({
                value: p.id,
                label: p.archived ? `${p.name} — ${t('archivedPool')}` : `${p.name} (${p.quantity})`,
              })),
            ]}
          />
          {canManage && (
            <div className="flex justify-end">
              <Button
                size="md"
                isLoading={action.busy}
                isDisabled={poolId === current}
                showTextWhileLoading
                onPress={() => void save()}
              >
                {t('save')}
              </Button>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
