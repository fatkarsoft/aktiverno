import { Building07 } from '@untitledui/icons';
import { getTranslations } from 'next-intl/server';
import { requireWorkspace } from '@/features/organizations/workspace';
import { Badge } from '@/ui/components/base/badges/badges';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

export default async function HomePage() {
  const t = await getTranslations();
  const { user, active } = await requireWorkspace();
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-display-xs font-semibold text-primary">{t('app.home.title', { name: user.name })}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-md text-tertiary">{t('app.home.subtitle', { organization: active.organization.name })}</p>
          {active.organization.capabilities.map((capability) => (
            <Badge key={capability} color="brand" size="sm">
              {t(`org.capabilities.${capability}`)}
            </Badge>
          ))}
        </div>
      </div>
      <section className="flex flex-col items-center gap-4 rounded-xl border border-secondary bg-primary px-6 py-12 text-center shadow-xs">
        <FeaturedIcon icon={Building07} color="gray" theme="modern" size="lg" />
        <div className="flex max-w-md flex-col gap-1">
          <h2 className="text-md font-semibold text-primary">{t('app.home.emptyTitle')}</h2>
          <p className="text-sm text-tertiary">{t('app.home.emptyBody')}</p>
        </div>
      </section>
    </div>
  );
}
