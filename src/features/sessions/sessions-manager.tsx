'use client';

import { ArrowLeft, ChevronLeft, ChevronRight, Edit01, Plus, Trash01 } from '@untitledui/icons';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import { useApiAction } from '@/features/shared/use-api-action';
import type { ScheduleView, SessionAvailability, SessionView } from '@/modules/reservations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { Checkbox } from '@/ui/components/base/checkbox/checkbox';
import { Input } from '@/ui/components/base/input/input';

const REASONS = [
  'NOT_SESSION_MODE',
  'DURATION_MISSING',
  'SESSION_EXISTS',
  'OUT_OF_RANGE',
  'SESSION_STARTED',
  'SESSION_CANCELLED',
  'SESSION_HAS_BOOKINGS',
  'CAPACITY_CONFLICT',
] as const;

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
/** Noon UTC of a calendar day: safe to format as that day in Europe/Istanbul. */
const dayInstant = (date: string) => new Date(`${date}T12:00:00Z`);

type Week = { from: string; to: string; today: string; horizonEnd: string };

/** Session plans (schedules) and the sessions of one week for a SESSION-mode activity (SPR-005-T001). */
export function SessionsManager({
  organizationId,
  activity,
  availability,
  schedules,
  sessions,
  week,
  canManage,
}: {
  organizationId: string;
  activity: {
    id: string;
    name: string;
    durationMinutes: number | null;
    bookingUnit: 'PARTICIPANT' | 'RESOURCE';
    status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  };
  availability: SessionAvailability[];
  schedules: ScheduleView[];
  sessions: SessionView[];
  week: Week;
  canManage: boolean;
}) {
  const t = useTranslations('activities.sessions');
  const headers = { 'x-organization-id': organizationId };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Button
          color="link-gray"
          size="sm"
          href={`/activities/${activity.id}`}
          iconLeading={ArrowLeft}
          className="self-start"
        >
          {activity.name}
        </Button>
        <div className="flex flex-col gap-1">
          <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
          <p className="text-sm text-tertiary">
            {activity.durationMinutes ? t('subtitle', { minutes: activity.durationMinutes }) : t('durationMissing')}
          </p>
        </div>
      </div>
      {activity.status !== 'ACTIVE' && <FormAlert tone="info">{t('notActive')}</FormAlert>}
      {/* Wide screens: plans on the left, the week's times on the right (owner request 2026-12-09). */}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="min-w-0">
          <Schedules
            activityId={activity.id}
            schedules={schedules}
            headers={headers}
            canManage={canManage}
            week={week}
          />
        </div>
        <div className="min-w-0">
          <WeekSessions
            activityId={activity.id}
            unit={activity.bookingUnit}
            sessions={sessions}
            availability={availability}
            headers={headers}
            canManage={canManage}
            week={week}
          />
        </div>
      </div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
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

/* ---------- plans ---------- */

type Draft = { name: string; validFrom: string; validTo: string; weekdays: number[]; startTimes: string[] };

function Schedules({
  activityId,
  schedules,
  headers,
  canManage,
  week,
}: {
  activityId: string;
  schedules: ScheduleView[];
  headers: Record<string, string>;
  canManage: boolean;
  week: Week;
}) {
  const t = useTranslations('activities.sessions');
  const tw = useTranslations('activities.weekdays');
  const format = useFormatter();
  const action = useApiAction('activities.sessions.errors', REASONS);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const date = (value: string) => format.dateTime(dayInstant(value), { dateStyle: 'medium' });

  const save = async (draft: Draft, id: string | null) => {
    setNotice(null);
    const body = {
      name: draft.name.trim() || null,
      validFrom: draft.validFrom,
      validTo: draft.validTo || null,
      weekdays: draft.weekdays,
      startTimes: draft.startTimes.filter(Boolean),
    };
    const result = await action.run(() =>
      apiRequest<{ created: number; removed: number }>(
        id ? `/api/v1/schedules/${id}` : `/api/v1/activities/${activityId}/schedules`,
        { method: id ? 'PUT' : 'POST', body, headers },
      ),
    );
    if (result) {
      setEditing(null);
      setNotice(t('plans.synced', { created: result.created, removed: result.removed }));
    }
  };
  const remove = async (id: string) => {
    setNotice(null);
    const result = await action.run(() =>
      apiRequest<{ removed: number }>(`/api/v1/schedules/${id}`, { method: 'DELETE', headers }),
    );
    if (result) {
      setConfirmDelete(null);
      setNotice(t('plans.deleted', { removed: result.removed }));
    }
  };

  return (
    <Section title={t('plans.title')} hint={t('plans.hint')}>
      {action.error && <FormAlert>{action.error}</FormAlert>}
      {notice && <FormAlert tone="info">{notice}</FormAlert>}
      {schedules.length === 0 && editing === null && <p className="text-sm text-tertiary">{t('plans.empty')}</p>}
      <ul className="flex flex-col gap-3">
        {schedules.map((schedule) =>
          editing === schedule.id ? (
            <li key={schedule.id}>
              <ScheduleForm
                initial={{
                  name: schedule.name ?? '',
                  validFrom: schedule.validFrom,
                  validTo: schedule.validTo ?? '',
                  weekdays: schedule.weekdays,
                  startTimes: schedule.startTimes,
                }}
                busy={action.busy}
                onCancel={() => setEditing(null)}
                onSave={(draft) => void save(draft, schedule.id)}
              />
            </li>
          ) : (
            <li
              key={schedule.id}
              className="flex flex-col gap-3 rounded-lg border border-secondary px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-semibold text-primary">{schedule.name || t('plans.unnamed')}</span>
                <span className="text-sm text-tertiary">
                  {schedule.validTo
                    ? t('plans.period', { from: date(schedule.validFrom), to: date(schedule.validTo) })
                    : t('plans.openEnded', { from: date(schedule.validFrom) })}
                </span>
                <span className="text-sm text-secondary">
                  {schedule.weekdays.length === 7
                    ? t('plans.everyDay')
                    : schedule.weekdays.map((d) => tw(`${d}` as '1')).join(', ')}{' '}
                  · {schedule.startTimes.join(', ')}
                </span>
              </div>
              {canManage &&
                (confirmDelete === schedule.id ? (
                  <div className="flex flex-col gap-2 sm:items-end">
                    <span className="text-sm text-secondary">{t('plans.deleteConfirm')}</span>
                    <div className="flex gap-2">
                      <Button size="sm" color="secondary" onPress={() => setConfirmDelete(null)}>
                        {t('cancel')}
                      </Button>
                      <Button
                        size="sm"
                        color="primary-destructive"
                        isLoading={action.busy}
                        onPress={() => void remove(schedule.id)}
                      >
                        {t('plans.delete')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button size="sm" color="secondary" iconLeading={Edit01} onPress={() => setEditing(schedule.id)}>
                      {t('plans.edit')}
                    </Button>
                    <Button
                      size="sm"
                      color="tertiary"
                      iconLeading={Trash01}
                      aria-label={t('plans.delete')}
                      onPress={() => setConfirmDelete(schedule.id)}
                    />
                  </div>
                ))}
            </li>
          ),
        )}
      </ul>
      {canManage &&
        (editing === 'new' ? (
          <ScheduleForm
            initial={{ name: '', validFrom: week.today, validTo: '', weekdays: [...WEEKDAYS], startTimes: ['09:00'] }}
            busy={action.busy}
            onCancel={() => setEditing(null)}
            onSave={(draft) => void save(draft, null)}
          />
        ) : (
          <div>
            <Button size="md" color="secondary" iconLeading={Plus} onPress={() => setEditing('new')}>
              {t('plans.add')}
            </Button>
          </div>
        ))}
    </Section>
  );
}

function ScheduleForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: Draft;
  busy: boolean;
  onSave: (draft: Draft) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('activities.sessions');
  const tw = useTranslations('activities.weekdays');
  const [draft, setDraft] = useState(initial);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSave(draft);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-lg border border-brand bg-primary p-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          label={t('plans.name')}
          placeholder={t('plans.namePlaceholder')}
          value={draft.name}
          onChange={(v) => set('name', v)}
          maxLength={60}
        />
        <Input
          label={t('plans.validFrom')}
          type="date"
          value={draft.validFrom}
          onChange={(v) => set('validFrom', v)}
          isRequired
          hideRequiredIndicator
        />
        <Input
          label={t('plans.validTo')}
          hint={t('plans.validToHint')}
          type="date"
          value={draft.validTo}
          onChange={(v) => set('validTo', v)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-secondary">{t('plans.weekdays')}</span>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {WEEKDAYS.map((day) => (
            <Checkbox
              key={day}
              label={tw(`${day}` as '1')}
              isSelected={draft.weekdays.includes(day)}
              onChange={(on) =>
                set('weekdays', on ? [...draft.weekdays, day] : draft.weekdays.filter((d) => d !== day))
              }
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-secondary">{t('plans.startTimes')}</span>
        <div className="flex flex-wrap items-end gap-3">
          {draft.startTimes.map((time, index) => (
            <div key={index} className="flex items-center gap-1">
              <Input
                aria-label={t('plans.startTime')}
                type="time"
                value={time}
                onChange={(v) =>
                  set(
                    'startTimes',
                    draft.startTimes.map((x, i) => (i === index ? v : x)),
                  )
                }
              />
              {draft.startTimes.length > 1 && (
                <Button
                  size="md"
                  color="tertiary"
                  iconLeading={Trash01}
                  aria-label={t('plans.removeTime')}
                  onPress={() =>
                    set(
                      'startTimes',
                      draft.startTimes.filter((_, i) => i !== index),
                    )
                  }
                />
              )}
            </div>
          ))}
          <Button
            size="md"
            color="link-gray"
            iconLeading={Plus}
            onPress={() => set('startTimes', [...draft.startTimes, ''])}
          >
            {t('plans.addTime')}
          </Button>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="md" color="secondary" onPress={onCancel}>
          {t('cancel')}
        </Button>
        <Button type="submit" size="md" isLoading={busy} isDisabled={draft.weekdays.length === 0} showTextWhileLoading>
          {t('plans.save')}
        </Button>
      </div>
    </form>
  );
}

/* ---------- sessions of one week ---------- */

function WeekSessions({
  activityId,
  unit,
  sessions,
  availability,
  headers,
  canManage,
  week,
}: {
  activityId: string;
  unit: 'PARTICIPANT' | 'RESOURCE';
  sessions: SessionView[];
  availability: SessionAvailability[];
  headers: Record<string, string>;
  canManage: boolean;
  week: Week;
}) {
  const t = useTranslations('activities.sessions');
  const format = useFormatter();
  const action = useApiAction('activities.sessions.errors', REASONS);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [extraDate, setExtraDate] = useState(week.from < week.today ? week.today : week.from);
  const [extraTime, setExtraTime] = useState('10:00');
  const [extraCap, setExtraCap] = useState('');
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.from, i));
  const base = `/activities/${activityId}/sessions`;

  const patch = (session: SessionView, body: Record<string, unknown>) =>
    action.run(() => apiRequest(`/api/v1/sessions/${session.id}`, { method: 'PATCH', body, headers }));
  const addExtra = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await action.run(() =>
      apiRequest(`/api/v1/activities/${activityId}/sessions`, {
        method: 'POST',
        body: { startsAt: `${extraDate}T${extraTime}`, capacityCap: extraCap.trim() ? Number(extraCap) : null },
        headers,
      }),
    );
  };

  const statusColor = (status: SessionView['status']) =>
    status === 'OPEN' ? 'success' : status === 'CLOSED' ? 'warning' : 'error';
  const time = (iso: string) => format.dateTime(new Date(iso), { hour: '2-digit', minute: '2-digit' });
  const remainingOf = new Map(availability.map((a) => [a.sessionId, a]));
  const remainingText = (session: SessionView) => {
    const a = remainingOf.get(session.id);
    const left =
      a?.remaining == null
        ? t('unlimited')
        : t(unit === 'PARTICIPANT' ? 'remainingPeople' : 'remainingUnits', { count: a.remaining });
    const cap =
      session.effectiveCap === null
        ? ''
        : ` · ${t('capacity', { booked: session.bookedSeats, cap: session.effectiveCap })}`;
    return `${left}${cap}`;
  };

  return (
    <Section title={t('week.title')} hint={t('week.hint')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-semibold text-primary">
          {format.dateTimeRange(dayInstant(week.from), dayInstant(week.to), { dateStyle: 'medium' })}
        </span>
        <div className="flex gap-2">
          <Button size="sm" color="secondary" iconLeading={ChevronLeft} href={`${base}?from=${addDays(week.from, -7)}`}>
            {t('week.previous')}
          </Button>
          <Button size="sm" color="secondary" href={base}>
            {t('week.today')}
          </Button>
          <Button
            size="sm"
            color="secondary"
            iconTrailing={ChevronRight}
            href={`${base}?from=${addDays(week.from, 7)}`}
          >
            {t('week.next')}
          </Button>
        </div>
      </div>
      {action.error && <FormAlert>{action.error}</FormAlert>}
      <div className="flex flex-col divide-y divide-secondary rounded-lg border border-secondary">
        {days.map((day) => {
          const list = sessions.filter((s) => s.start.startsWith(day));
          return (
            <div key={day} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:gap-6">
              <span className="w-40 shrink-0 text-sm font-medium text-secondary">
                {format.dateTime(dayInstant(day), { weekday: 'long', day: 'numeric', month: 'long' })}
              </span>
              {list.length === 0 ? (
                <span className="text-sm text-quaternary">
                  {day > week.horizonEnd ? t('week.beyondHorizon') : t('week.none')}
                </span>
              ) : (
                <ul className="flex flex-1 flex-col gap-2">
                  {list.map((session) => {
                    const future = new Date(session.startsAt) > new Date();
                    return (
                      <li key={session.id} className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="text-sm font-semibold text-primary tabular-nums">
                            {time(session.startsAt)}–{time(session.endsAt)}
                          </span>
                          <Badge color={statusColor(session.status)} size="sm">
                            {t(`status.${session.status}`)}
                          </Badge>
                          <span className="text-sm text-tertiary">{remainingText(session)}</span>
                          {session.scheduleId === null && (
                            <Badge color="gray" size="sm">
                              {t('manual')}
                            </Badge>
                          )}
                        </div>
                        {canManage && future && session.status !== 'CANCELLED' && (
                          <div className="flex items-center gap-2">
                            {confirmCancel === session.id ? (
                              <>
                                <span className="text-sm text-secondary">{t('cancelConfirm')}</span>
                                <Button size="sm" color="secondary" onPress={() => setConfirmCancel(null)}>
                                  {t('cancel')}
                                </Button>
                                <Button
                                  size="sm"
                                  color="primary-destructive"
                                  isLoading={action.busy}
                                  onPress={() =>
                                    void patch(session, { status: 'CANCELLED' }).then(() => setConfirmCancel(null))
                                  }
                                >
                                  {t('cancelSession')}
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  color="secondary"
                                  isDisabled={action.busy}
                                  onPress={() =>
                                    void patch(session, { status: session.status === 'OPEN' ? 'CLOSED' : 'OPEN' })
                                  }
                                >
                                  {session.status === 'OPEN' ? t('close') : t('reopen')}
                                </Button>
                                <Button size="sm" color="tertiary" onPress={() => setConfirmCancel(session.id)}>
                                  {t('cancelSession')}
                                </Button>
                              </>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {canManage && (
        <form onSubmit={(e) => void addExtra(e)} className="flex flex-col gap-3 border-t border-secondary pt-4">
          <span className="text-sm font-semibold text-primary">{t('extra.title')}</span>
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <Input
              label={t('extra.date')}
              type="date"
              value={extraDate}
              onChange={setExtraDate}
              isRequired
              hideRequiredIndicator
            />
            <Input
              label={t('extra.time')}
              type="time"
              value={extraTime}
              onChange={setExtraTime}
              isRequired
              hideRequiredIndicator
            />
            <Input
              label={t('extra.cap')}
              hint={t('extra.capHint')}
              type="number"
              value={extraCap}
              onChange={setExtraCap}
            />
            <Button type="submit" size="md" iconLeading={Plus} isLoading={action.busy} showTextWhileLoading>
              {t('extra.submit')}
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}
