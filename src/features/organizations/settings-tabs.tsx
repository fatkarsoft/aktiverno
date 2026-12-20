'use client';

import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { Link as AriaLink } from 'react-aria-components';
import { cx } from '@/ui/utils/cx';

/** Sub-navigation of the settings area (Untitled UI underline tabs pattern). */
export function SettingsTabs({ isProvider }: { isProvider: boolean }) {
  const t = useTranslations('org.settingsNav');
  const tb = useTranslations('activities.settings');
  const tp = useTranslations('activities.prices');
  const pathname = usePathname();
  const tabs = [
    { href: '/settings/organization', label: t('organization') },
    { href: '/settings/team', label: t('team') },
    ...(isProvider
      ? [
          { href: '/settings/booking', label: tb('tab') },
          { href: '/settings/prices', label: tp('tab') },
        ]
      : []),
  ];
  return (
    <nav className="flex gap-3 border-b border-secondary">
      {tabs.map((tab) => {
        const current = pathname.startsWith(tab.href);
        return (
          <AriaLink
            key={tab.href}
            href={tab.href}
            aria-current={current ? 'page' : undefined}
            className={cx(
              '-mb-px border-b-2 px-1 pb-3 text-sm font-semibold outline-focus-ring transition focus-visible:outline-2',
              current
                ? 'border-fg-brand-primary_alt text-brand-secondary'
                : 'border-transparent text-quaternary hover:text-secondary',
            )}
          >
            {tab.label}
          </AriaLink>
        );
      })}
    </nav>
  );
}
