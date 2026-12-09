'use client';

import {
  BarChartSquare02,
  Building07,
  Calendar,
  CalendarCheck01,
  ClipboardCheck,
  Compass03,
  Home02,
  LogOut01,
  Menu02,
  Settings01,
  Truck01,
  Users01,
  XClose,
} from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Button as AriaButton, Dialog, Link as AriaLink, Modal, ModalOverlay } from 'react-aria-components';
import { authClient } from '@/features/auth/auth-client';
import { FormAlert } from '@/features/auth/auth-card';
import { AppLogo } from '@/ui/app-logo';
import { Avatar } from '@/ui/components/base/avatar/avatar';
import { ThemeToggle } from '@/ui/theme-toggle';
import { cx } from '@/ui/utils/cx';
import { OrganizationSwitcher, type SwitcherOrganization } from './organization-switcher';
import { AttentionBell, Breadcrumbs, NewBookingButton, QuickSearch } from './topbar';

export type ShellUser = { name: string; email: string };
export type ShellWorkspace = {
  organizations: SwitcherOrganization[];
  activeOrganizationId: string;
  isProvider: boolean;
  canReadBookings: boolean;
  canCreateBooking: boolean;
  /** `report:read` or `report:read-own` (S12). */
  canReadReports: boolean;
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase())
    .join('');

/**
 * Application frame (Untitled UI sidebar navigation pattern, owner request 2026-12-09): a fixed left sidebar on large
 * screens; on small screens a top bar whose menu button opens the same sidebar as a drawer. Shows the organization
 * workspace, or the Aktiverno platform admin area (`workspace` omitted). The organization switcher only appears for
 * users with several organizations (ADR-0012).
 */
export function AppShell({
  user,
  workspace,
  isPlatformAdmin = false,
  children,
}: {
  user: ShellUser;
  workspace?: ShellWorkspace;
  isPlatformAdmin?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations();
  const [menuOpen, setMenuOpen] = useState(false);
  const home = workspace ? '/' : '/admin';
  // The drawer is a modal (focus trap, scroll lock, hidden background): close it when the desktop sidebar takes over.
  useEffect(() => {
    if (!menuOpen) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const close = () => desktop.matches && setMenuOpen(false);
    close();
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, [menuOpen]);

  return (
    <div className="min-h-dvh bg-secondary_subtle">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 border-r border-secondary bg-primary lg:block">
        <Sidebar user={user} workspace={workspace} isPlatformAdmin={isPlatformAdmin} />
      </aside>

      <ModalOverlay
        isOpen={menuOpen}
        onOpenChange={setMenuOpen}
        isDismissable
        className="fixed inset-0 z-40 bg-overlay/70 lg:hidden"
      >
        <Modal className="fixed inset-y-0 left-0 w-80 max-w-[85vw] border-r border-secondary bg-primary shadow-xl outline-none">
          <Dialog aria-label={t('app.menu')} className="relative h-full outline-none">
            <AriaButton
              aria-label={t('app.closeMenu')}
              onPress={() => setMenuOpen(false)}
              className="absolute top-4 right-3 z-10 flex cursor-pointer items-center rounded-lg p-2 text-fg-quaternary outline-focus-ring hover:bg-primary_hover focus-visible:outline-2"
            >
              <XClose className="size-5" aria-hidden="true" />
            </AriaButton>
            <Sidebar
              user={user}
              workspace={workspace}
              isPlatformAdmin={isPlatformAdmin}
              onNavigate={() => setMenuOpen(false)}
            />
          </Dialog>
        </Modal>
      </ModalOverlay>

      <div className="lg:pl-72">
        {/* Top bar (owner request 2026-12-09): page path, quick search, bell, new booking; sticky. */}
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-secondary bg-primary px-4 md:px-8">
          <AriaLink
            href={home}
            aria-label={t('common.appName')}
            className="rounded-md outline-focus-ring focus-visible:outline-2 lg:hidden"
          >
            <AppLogo />
          </AriaLink>
          <div className="hidden min-w-0 flex-1 lg:block">
            <Breadcrumbs />
          </div>
          <div className="ml-auto flex items-center gap-2">
            {workspace?.canReadBookings && (
              <>
                <div className="hidden w-80 md:block">
                  <QuickSearch organizationId={workspace.activeOrganizationId} />
                </div>
                <AttentionBell organizationId={workspace.activeOrganizationId} isProvider={workspace.isProvider} />
              </>
            )}
            {workspace?.canCreateBooking && (
              <div className="hidden sm:block">
                <NewBookingButton isProvider={workspace.isProvider} />
              </div>
            )}
            <AriaButton
              aria-label={t('app.openMenu')}
              onPress={() => setMenuOpen(true)}
              className="flex cursor-pointer items-center rounded-lg p-2 text-fg-quaternary outline-focus-ring hover:bg-primary_hover focus-visible:outline-2 lg:hidden"
            >
              <Menu02 className="size-6" aria-hidden="true" />
            </AriaButton>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1920px] px-4 py-6 md:px-8 md:py-8 2xl:px-10">{children}</main>
      </div>
    </div>
  );
}

function Sidebar({
  user,
  workspace,
  isPlatformAdmin,
  onNavigate,
}: {
  user: ShellUser;
  workspace?: ShellWorkspace;
  isPlatformAdmin: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const nav = workspace
    ? [
        { href: '/', label: t('app.nav.home'), icon: Home02 },
        { href: '/bookings', label: t('bookings.nav'), icon: CalendarCheck01 },
        { href: '/calendar', label: t('calendar.nav'), icon: Calendar },
        ...(workspace.isProvider
          ? [
              { href: '/activities', label: t('activities.nav'), icon: Compass03 },
              { href: '/resources', label: t('resources.nav'), icon: Truck01 },
            ]
          : [{ href: '/providers', label: t('providers.nav'), icon: Building07 }]),
        ...(workspace.canReadReports ? [{ href: '/reports', label: t('reports.nav'), icon: BarChartSquare02 }] : []),
      ]
    : [
        { href: '/admin', label: t('admin.nav'), icon: Building07 },
        { href: '/admin/users', label: t('admin.navUsers'), icon: Users01 },
        { href: '/admin/audit', label: t('admin.navAudit'), icon: ClipboardCheck },
      ];
  const footerNav = workspace
    ? [
        { href: '/settings', label: t('app.nav.settings'), icon: Settings01 },
        ...(isPlatformAdmin ? [{ href: '/admin', label: t('admin.nav'), icon: Building07 }] : []),
      ]
    : [];

  const isCurrent = (href: string) =>
    href === '/'
      ? pathname === href
      : href === '/admin'
        ? pathname === href || pathname.startsWith('/admin/organizations')
        : pathname.startsWith(href);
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

  const item = ({ href, label, icon: Icon }: (typeof nav)[number]) => (
    <li key={href}>
      <AriaLink
        href={href}
        onPress={onNavigate}
        aria-current={isCurrent(href) ? 'page' : undefined}
        className={cx(
          'flex items-center gap-3 rounded-md px-3 py-2 text-md font-semibold text-secondary outline-focus-ring transition hover:bg-primary_hover hover:text-secondary_hover focus-visible:outline-2',
          isCurrent(href) && 'bg-primary_hover text-secondary_hover',
        )}
      >
        <Icon
          className={cx('size-5 shrink-0', isCurrent(href) ? 'text-fg-brand-primary' : 'text-fg-quaternary')}
          aria-hidden="true"
        />
        {label}
      </AriaLink>
    </li>
  );

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-4 pt-6 pb-4">
      <div className="flex flex-col gap-5 px-2">
        <AriaLink
          href={workspace ? '/' : '/admin'}
          onPress={onNavigate}
          aria-label={t('common.appName')}
          className="self-start rounded-md outline-focus-ring focus-visible:outline-2"
        >
          <AppLogo />
        </AriaLink>
        {workspace ? (
          workspace.organizations.length > 1 ? (
            <OrganizationSwitcher organizations={workspace.organizations} activeId={workspace.activeOrganizationId} />
          ) : (
            <span className="truncate text-sm font-semibold text-tertiary">{workspace.organizations[0]?.name}</span>
          )
        ) : (
          <span className="text-sm font-semibold text-tertiary">{t('admin.title')}</span>
        )}
      </div>

      <nav aria-label={t('app.menu')} className="flex-1">
        <ul className="flex flex-col gap-0.5">{nav.map(item)}</ul>
      </nav>

      <div className="flex flex-col gap-4">
        {footerNav.length > 0 && <ul className="flex flex-col gap-0.5">{footerNav.map(item)}</ul>}
        {signOutFailed && <FormAlert>{t('common.signOutFailed')}</FormAlert>}
        <div className="flex items-center gap-3 border-t border-secondary px-2 pt-5">
          <Avatar size="md" initials={initials(user.name)} alt={user.name} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-semibold text-primary">{user.name}</span>
            <span className="truncate text-sm text-tertiary">{user.email}</span>
          </div>
          <ThemeToggle />
          <AriaButton
            aria-label={t('common.signOut')}
            onPress={() => void signOut()}
            className="flex cursor-pointer items-center rounded-lg p-2 text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover focus-visible:outline-2"
          >
            <LogOut01 className="size-5" aria-hidden="true" />
          </AriaButton>
        </div>
      </div>
    </div>
  );
}
