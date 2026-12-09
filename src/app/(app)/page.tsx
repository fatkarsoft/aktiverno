import { BankNote01, Bell01, CalendarCheck01, Hourglass03, Users01 } from '@untitledui/icons';
import { getTranslations } from 'next-intl/server';
import { BookingRows, Kpi, Panel, SessionsToday, WeekStrip } from '@/features/dashboard/dashboard-parts';
import { requireWorkspace } from '@/features/organizations/workspace';
import { formatLira } from '@/features/shared/money';
import { getDashboard } from '@/modules/reservations';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';

/** Start page (S10, PRD §12): today's operation for providers, the coming week for agencies. */
export default async function HomePage() {
  const t = await getTranslations();
  const th = await getTranslations('app.home');
  const tOrg = await getTranslations('org');
  const { user, active } = await requireWorkspace();
  const board = active.permissions.includes('booking:read') ? await getDashboard(active) : null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-display-xs font-semibold text-primary">{t('app.home.title', { name: user.name })}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-md text-tertiary">{t('app.home.subtitle', { organization: active.organization.name })}</p>
          <Badge color="brand" size="sm">
            {tOrg(`kinds.${active.organization.kind}`)}
          </Badge>
        </div>
      </div>
      {board?.kind === 'PROVIDER' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:gap-6">
            <Kpi label={th('todayBookings')} value={board.todayBookings} icon={CalendarCheck01} />
            <Kpi
              icon={Users01}
              label={th('todayPeople')}
              value={board.todayPeople}
              hint={
                board.todayUnits > 0
                  ? th('peopleUnits', { people: board.todayPeople, units: board.todayUnits })
                  : undefined
              }
            />
            <Kpi label={th('todayRevenue')} value={`${formatLira(board.todayRevenueMinor)} TL`} icon={BankNote01} />
            <Kpi
              icon={Bell01}
              label={th('pending')}
              value={board.pendingDecisions}
              action={
                <Button
                  size="sm"
                  color={board.pendingDecisions > 0 ? 'primary' : 'secondary'}
                  href="/bookings?status=PENDING"
                  className="self-start"
                >
                  {th('seePending')}
                </Button>
              }
            />
          </div>
          <div className="grid gap-6 xl:grid-cols-5">
            <div className="xl:col-span-3">
              <Panel title={th('sessionsTitle')}>
                <SessionsToday sessions={board.sessions} />
              </Panel>
            </div>
            <div className="xl:col-span-2">
              <Panel
                title={th('nextTitle')}
                action={
                  <Button size="sm" color="link-color" href="/bookings">
                    {th('allBookings')}
                  </Button>
                }
              >
                <BookingRows bookings={board.next} isAgency={false} empty={th('nextEmpty')} />
              </Panel>
            </div>
          </div>
          <Panel
            title={th('weekTitle')}
            action={
              <Button size="sm" color="link-color" href="/calendar">
                {th('openCalendar')}
              </Button>
            }
          >
            <WeekStrip week={board.week} today={board.today} />
          </Panel>
        </>
      )}
      {board?.kind === 'AGENCY' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:gap-6">
            <Kpi label={th('upcoming')} value={board.upcomingBookings} icon={CalendarCheck01} />
            <Kpi
              icon={Hourglass03}
              label={th('waiting')}
              value={board.waiting}
              action={
                <Button size="sm" color="secondary" href="/bookings?status=PENDING" className="self-start">
                  {th('seePending')}
                </Button>
              }
            />
            <Kpi
              label={th('agencyTitle')}
              value={<span className="text-md font-normal text-tertiary">{th('agencyBody')}</span>}
              action={
                <Button size="sm" href="/providers" className="self-start">
                  {th('agencyLink')}
                </Button>
              }
            />
          </div>
          <div className="grid gap-6 xl:grid-cols-5">
            <div className="xl:col-span-3">
              <Panel
                title={th('agencyNextTitle')}
                action={
                  <Button size="sm" color="link-color" href="/bookings">
                    {th('allBookings')}
                  </Button>
                }
              >
                <BookingRows bookings={board.next} isAgency empty={th('agencyNextEmpty')} />
              </Panel>
            </div>
            <div className="xl:col-span-2">
              <Panel
                title={th('weekTitle')}
                action={
                  <Button size="sm" color="link-color" href="/calendar">
                    {th('openCalendar')}
                  </Button>
                }
              >
                <WeekStrip week={board.week} today={board.today} />
              </Panel>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
