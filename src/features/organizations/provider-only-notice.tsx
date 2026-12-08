import { Compass03 } from '@untitledui/icons';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/ui/components/base/buttons/button';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

/** Shown to agencies on provider-only pages (activities, resources, booking rules) instead of a bare 404 (ADR-0012). */
export async function ProviderOnlyNotice() {
  const t = await getTranslations('org.providerOnly');
  return (
    <section className="flex flex-col items-center gap-4 rounded-xl border border-secondary bg-primary px-6 py-12 text-center shadow-xs">
      <FeaturedIcon icon={Compass03} color="gray" theme="modern" size="lg" />
      <div className="flex max-w-md flex-col gap-1">
        <h1 className="text-md font-semibold text-primary">{t('title')}</h1>
        <p className="text-sm text-tertiary">{t('body')}</p>
      </div>
      <Button size="md" color="secondary" href="/">
        {t('home')}
      </Button>
    </section>
  );
}
