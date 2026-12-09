'use client';

import {
  Building07,
  Calendar,
  CalendarCheck01,
  Compass03,
  Home02,
  LogOut01,
  Settings01,
  Truck01,
} from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button as AriaButton, Link as AriaLink } from 'react-aria-components';
import { authClient } from '@/features/auth/auth-client';
import { FormAlert } from '@/features/auth/auth-card';
import { AppLogo } from '@/ui/app-logo';
import { Avatar } from '@/ui/components/base/avatar/avatar';
import { Dropdown } from '@/ui/components/base/dropdown/dropdown';
import { OrganizationSwitcher, type SwitcherOrganization } from './organization-switcher';
import { ThemeToggle } from '@/ui/theme-toggle';
import { cx } from '@/ui/utils/cx';

export type ShellUser = { name: string; email: string };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase())
    .join('');

/**
 * Top navigation (Untitled UI header navigation pattern): the organization workspace, or the Aktiverno platform admin
 * area (`workspace` omitted). The organization switcher only appears for users with several organizations (ADR-0012).
 */
export function AppHeader({
  user,
  workspace,
  isPlatformAdmin = false,
}: {
  user: ShellUser;
  workspace?: { organizations: SwitcherOrganization[]; activeOrganizationId: string; isProvider: boolean };
  isPlatformAdmin?: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const nav = workspace
    ? [
        { href: '/', label: t('app.nav.home'), icon: Home02 },
        ...(workspace.isProvider
          ? [
              { href: '/bookings', label: t('bookings.nav'), icon: CalendarCheck01 },
              { href: '/calendar', label: t('calendar.nav'), icon: Calendar },
              { href: '/activities', label: t('activities.nav'), icon: Compass03 },
              { href: '/resources', label: t('resources.nav'), icon: Truck01 },
            ]
          : [
              { href: '/bookings', label: t('bookings.nav'), icon: CalendarCheck01 },
              { href: '/calendar', label: t('calendar.nav'), icon: Calendar },
              { href: '/providers', label: t('providers.nav'), icon: Building07 },
            ]),
        { href: '/settings', label: t('app.nav.settings'), icon: Settings01 },
        ...(isPlatformAdmin ? [{ href: '/admin', label: t('admin.nav'), icon: Building07 }] : []),
      ]
    : [{ href: '/admin', label: t('admin.nav'), icon: Building07 }];

  const isCurrent = (href: string) =>
    href === '/' || href === '/admin' ? pathname === href : pathname.startsWith(href);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const signOut = async () => {
    setSignOutFailed(false);
    try {
      const { error } = await authClient.signOut();
      if (error) return setSignOutFailed(true); // session still valid: stay and let the user retry
    } catch {
      return setSignOutFailed(true);
    }
    router.replace('/sign-in');
    router.refresh();
  };

  return (
    <header className="border-b border-secondary bg-primary">
      <div className="mx-auto flex h-16 max-w-container items-center justify-between gap-4 px-4 md:px-8">
        <div className="flex items-center gap-6">
          <AriaLink
            href={workspace ? '/' : '/admin'}
            aria-label={t('common.appName')}
            className="rounded-md outline-focus-ring focus-visible:outline-2"
          >
            <AppLogo />
          </AriaLink>
          {workspace &&
            (workspace.organizations.length > 1 ? (
              <OrganizationSwitcher organizations={workspace.organizations} activeId={workspace.activeOrganizationId} />
            ) : (
              <span className="max-w-56 truncate text-sm font-semibold text-secondary">
                {workspace.organizations[0]?.name}
              </span>
            ))}
          {!workspace && <span className="text-sm font-semibold text-secondary">{t('admin.title')}</span>}
          <nav className="hidden items-center gap-1 lg:flex">
            {nav.map(({ href, label, icon: Icon }) => (
              <AriaLink
                key={href}
                href={href}
                aria-current={isCurrent(href) ? 'page' : undefined}
                className={cx(
                  'flex items-center gap-2 rounded-md px-3 py-2 text-md font-semibold text-secondary outline-focus-ring transition hover:bg-primary_hover hover:text-secondary_hover focus-visible:outline-2',
                  isCurrent(href) && 'bg-active text-secondary_hover',
                )}
              >
                <Icon className="size-5 text-fg-quaternary" aria-hidden="true" />
                {label}
              </AriaLink>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Dropdown.Root>
            <AriaButton
              aria-label={t('app.userMenu')}
              className="ml-2 cursor-pointer rounded-full outline-focus-ring focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Avatar size="md" initials={initials(user.name)} alt={user.name} />
            </AriaButton>
            <Dropdown.Popover className="w-64">
              <div className="flex flex-col border-b border-secondary px-4 py-3">
                <span className="truncate text-sm font-semibold text-primary">{user.name}</span>
                <span className="truncate text-sm text-tertiary">{user.email}</span>
              </div>
              <Dropdown.Menu onAction={(key) => key === 'sign-out' && void signOut()}>
                <Dropdown.Item id="sign-out" icon={LogOut01} label={t('common.signOut')} />
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown.Root>
        </div>
      </div>
      {signOutFailed && (
        <div className="mx-auto max-w-container px-4 pb-3 md:px-8">
          <FormAlert>{t('common.signOutFailed')}</FormAlert>
        </div>
      )}
    </header>
  );
}
