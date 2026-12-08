import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';
import { requireWorkspace } from '@/features/organizations/workspace';
import { SessionsManager } from '@/features/sessions/sessions-manager';
import { getActivity } from '@/modules/catalog';
import {
  addDays,
  isDate,
  listSchedules,
  listSessions,
  SESSION_HORIZON_DAYS,
  sessionAvailability,
} from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { isUuid } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('activities.sessions'))('title') };
}

const WEEK = 7;

/** Sessions and session plans of one SESSION-mode activity (SPR-005-T001). `?from=YYYY-MM-DD` selects the week shown. */
export default async function ActivitySessionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  if (!isUuid(id)) notFound();
  const activity = await getActivity(active, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  });
  if (!activity) notFound();
  if (activity.bookingMode !== 'SESSION') notFound();
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const from = typeof query.from === 'string' && isDate(query.from) ? query.from : today;
  const to = addDays(from, WEEK - 1);
  const [schedules, sessions, availability] = await Promise.all([
    listSchedules(active, id),
    listSessions(active, id, { from, to }),
    sessionAvailability(active, id, { from, to }),
  ]);
  return (
    <div className="max-w-5xl">
      <SessionsManager
        key={`${active.organization.organizationId}:${id}:${from}`}
        organizationId={active.organization.organizationId}
        activity={{
          id: activity.id,
          name: activity.name,
          durationMinutes: activity.durationMinutes,
          bookingUnit: activity.bookingUnit,
          status: activity.status,
        }}
        availability={availability}
        schedules={schedules}
        sessions={sessions}
        week={{ from, to, today, horizonEnd: addDays(today, SESSION_HORIZON_DAYS) }}
        canManage={active.permissions.includes('schedule:manage')}
      />
    </div>
  );
}
