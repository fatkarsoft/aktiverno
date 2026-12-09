import { Building07 } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireWorkspace } from '@/features/organizations/workspace';
import { listProviders } from '@/modules/organizations';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('providers'))('title') };
}

/** Agencies: every active provider (ADR-0012, no partnerships; owner decision 2026-12-09). */
export default async function ProvidersPage() {
  const t = await getTranslations('providers');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'AGENCY') redirect('/');
  const providers = await listProviders(active);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
        <p className="text-md text-tertiary">{t('subtitle')}</p>
      </div>
      {providers.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-xl border border-secondary bg-primary px-6 py-10 text-center shadow-xs">
          <FeaturedIcon icon={Building07} color="gray" theme="modern" size="lg" />
          <p className="text-md font-semibold text-primary">{t('empty')}</p>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {providers.map((p) => (
            <li key={p.id}>
              <Link
                href={`/providers/${p.id}`}
                className="flex h-full flex-col gap-2 rounded-xl border border-secondary bg-primary p-5 shadow-xs outline-focus-ring transition hover:bg-primary_hover focus-visible:outline-2"
              >
                <span className="text-md font-semibold text-primary">{p.name}</span>
                {(p.contactPhone || p.contactEmail) && (
                  <span className="text-sm text-tertiary">
                    {[p.contactPhone, p.contactEmail].filter(Boolean).join(' · ')}
                  </span>
                )}
                <span className="mt-auto text-sm font-semibold text-brand-secondary">{t('activities')} →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
