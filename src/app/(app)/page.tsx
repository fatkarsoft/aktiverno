import { Building07, CalendarCheck01 } from '@untitledui/icons';
import { getTranslations } from 'next-intl/server';
import { requireWorkspace } from '@/features/organizations/workspace';
import { countPendingBookings } from '@/modules/reservations';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

export default async function HomePage() {
  const t = await getTranslations();
  const tOrg = await getTranslations('org');
  const { user, active } = await requireWorkspace();
  const isProvider = active.organization.kind === 'PROVIDER';
  const pending = isProvider && active.permissions.includes('booking:read') ? await countPendingBookings(active) : null;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-display-xs font-semibold text-primary">{t('app.home.title', { name: user.name })}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-md text-tertiary">{t('app.home.subtitle', { organization: active.organization.name })}</p>
          <Badge color="brand" size="sm">
            {tOrg(`kinds.${active.organization.kind}`)}
          </Badge>
        </div>
      </div>
      {pending !== null ? (
        <section className="flex flex-col items-center gap-4 rounded-xl border border-secondary bg-primary px-6 py-12 text-center shadow-xs">
          <FeaturedIcon icon={CalendarCheck01} color={pending > 0 ? 'warning' : 'gray'} theme="modern" size="lg" />
          <div className="flex max-w-md flex-col gap-1">
            <h2 className="text-md font-semibold text-primary">{t('app.home.pendingTitle', { count: pending })}</h2>
            <p className="text-sm text-tertiary">{t('app.home.pendingBody')}</p>
          </div>
          <Button size="md" color={pending > 0 ? 'primary' : 'secondary'} href="/bookings?status=PENDING">
            {t('app.home.pendingLink')}
          </Button>
        </section>
      ) : !isProvider ? (
        <section className="flex flex-col items-center gap-4 rounded-xl border border-secondary bg-primary px-6 py-12 text-center shadow-xs">
          <FeaturedIcon icon={Building07} color="gray" theme="modern" size="lg" />
          <div className="flex max-w-md flex-col gap-1">
            <h2 className="text-md font-semibold text-primary">{t('app.home.agencyTitle')}</h2>
            <p className="text-sm text-tertiary">{t('app.home.agencyBody')}</p>
          </div>
          <Button size="md" href="/providers">
            {t('app.home.agencyLink')}
          </Button>
        </section>
      ) : null}
    </div>
  );
}
