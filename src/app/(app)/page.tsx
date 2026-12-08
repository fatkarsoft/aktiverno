import { Building07 } from '@untitledui/icons';
import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { getCurrentUser } from '@/modules/identity';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

export default async function HomePage() {
  const t = await getTranslations('app.home');
  const user = await getCurrentUser(await headers());
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('title', { name: user?.name ?? '' })}</h1>
        <p className="text-md text-tertiary">{t('subtitle')}</p>
      </div>
      <section className="flex flex-col items-center gap-4 rounded-xl border border-secondary bg-primary px-6 py-12 text-center shadow-xs">
        <FeaturedIcon icon={Building07} color="gray" theme="modern" size="lg" />
        <div className="flex max-w-md flex-col gap-1">
          <h2 className="text-md font-semibold text-primary">{t('emptyTitle')}</h2>
          <p className="text-sm text-tertiary">{t('emptyBody')}</p>
        </div>
      </section>
    </div>
  );
}
