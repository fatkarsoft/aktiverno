'use client';

import { Bell01, ChevronRight, Plus, SearchLg } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  Button as AriaButton,
  ComboBox,
  Dialog,
  DialogTrigger,
  Input as AriaInput,
  Link as AriaLink,
  ListBox,
  ListBoxItem,
  Popover,
} from 'react-aria-components';
import { BookingStatusBadge } from '@/features/bookings/status-badge';
import { apiRequest } from '@/features/organizations/api-client';
import { useRealtime } from '@/features/realtime/realtime-client';
import type { Attention, BookingView } from '@/modules/reservations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { cx } from '@/ui/utils/cx';

/** Path segments without a page of their own link to the page that lists them. */
const LIST_PAGES: Record<string, string> = { '/admin/organizations': '/admin' };
const hrefOf = (segments: string[]) => {
  const path = `/${segments.join('/')}`;
  return LIST_PAGES[path] ?? path;
};
const isId = (segment: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(segment) || segment.length > 24;

/** Page path from the URL (S10+): known segments get names, IDs read "Detay"; the last item is the current page. */
export function Breadcrumbs() {
  const t = useTranslations('topbar');
  const pathname = usePathname();
  const segments = pathname.split('/').filter(Boolean);
  const all = [
    ...(segments[0] === 'admin' ? [] : [{ href: '/', label: t('crumbs.home') }]),
    ...segments.map((segment, i) => ({
      href: hrefOf(segments.slice(0, i + 1)),
      label: isId(segment)
        ? t('crumbs.detail')
        : t.has(`crumbs.${segment}` as 'crumbs.home')
          ? t(`crumbs.${segment}` as 'crumbs.home')
          : segment,
    })),
  ];
  // Segments that link to the same list page (/admin and /admin/organizations) collapse into the more specific one.
  const crumbs = all.filter((c, i) => all[i + 1]?.href !== c.href);
  return (
    <nav aria-label={t('breadcrumb')} className="min-w-0">
      <ol className="flex items-center gap-1 text-sm">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.href} className="flex min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight className="size-4 shrink-0 text-fg-quaternary" aria-hidden="true" />}
              {last ? (
                <span aria-current="page" className="truncate font-semibold text-brand-secondary">
                  {c.label}
                </span>
              ) : (
                <AriaLink
                  href={c.href}
                  className="truncate rounded-md px-1 font-medium text-tertiary outline-focus-ring hover:text-secondary focus-visible:outline-2"
                >
                  {c.label}
                </AriaLink>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Quick search by booking number or guest name across all the organization's bookings; choosing a result opens it. */
export function QuickSearch({ organizationId }: { organizationId: string }) {
  const t = useTranslations('topbar');
  const tb = useTranslations('bookings');
  const router = useRouter();
  const [text, setText] = useState('');
  const [results, setResults] = useState<{ q: string; items: BookingView[] } | null>(null);
  const q = text.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void apiRequest<{ data: BookingView[] }>(`/api/v1/bookings/search?q=${encodeURIComponent(q)}`, {
        method: 'GET',
        headers: { 'x-organization-id': organizationId },
      }).then((r) => {
        if (!cancelled) setResults({ q, items: r.ok ? r.data.data : [] });
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, organizationId]);
  const items = q.length >= 2 && results?.q === q ? results.items : [];

  return (
    <ComboBox
      aria-label={t('search')}
      inputValue={text}
      onInputChange={setText}
      items={items}
      menuTrigger="input"
      allowsEmptyCollection
      onSelectionChange={(key) => {
        if (!key) return;
        setText('');
        router.push(`/bookings/${String(key)}`);
      }}
      className="relative w-full max-w-sm"
    >
      <SearchLg
        className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-fg-quaternary"
        aria-hidden="true"
      />
      <AriaInput
        placeholder={t('searchPlaceholder')}
        maxLength={60}
        className="w-full rounded-lg bg-primary py-2 pr-3 pl-10 text-md text-primary shadow-xs ring-1 ring-primary outline-none ring-inset placeholder:text-placeholder focus:ring-2 focus:ring-brand"
      />
      <Popover
        placement="bottom start"
        className="w-(--trigger-width) min-w-80 overflow-hidden rounded-lg bg-primary shadow-lg ring-1 ring-secondary_alt outline-none"
      >
        <ListBox
          className="max-h-96 overflow-y-auto p-1.5 outline-none"
          renderEmptyState={() => (
            <p className="px-3 py-2 text-sm text-tertiary">{q.length < 2 ? t('searchHint') : t('searchEmpty')}</p>
          )}
        >
          {(b: BookingView) => (
            <ListBoxItem
              id={b.id}
              textValue={`${b.number} ${b.leadGuestName}`}
              className="flex cursor-pointer flex-col gap-0.5 rounded-md px-3 py-2 text-sm outline-none data-focused:bg-primary_hover"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold text-primary">
                  {b.number} · {b.leadGuestName}
                </span>
                <BookingStatusBadge status={b.status} />
              </span>
              <span className="text-tertiary">
                {b.start.slice(0, 10).split('-').reverse().join('.')} {b.start.slice(11)} · {b.activityName} ·{' '}
                {b.units > 0 ? tb('units', { count: b.units }) : tb('people', { count: b.participants })}
              </span>
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  );
}

/**
 * Bell with the number of bookings waiting (providers: for their decision; agencies: for providers). Refreshes on
 * realtime booking events, on navigation and when opened; polls every minute while realtime is not live.
 */
export function AttentionBell({ organizationId, isProvider }: { organizationId: string; isProvider: boolean }) {
  const t = useTranslations('topbar');
  const pathname = usePathname();
  const [attention, setAttention] = useState<Attention | null>(null);
  const load = useCallback(() => {
    void apiRequest<Attention>('/api/v1/bookings/attention', {
      method: 'GET',
      headers: { 'x-organization-id': organizationId },
    }).then((r) => r.ok && setAttention(r.data));
  }, [organizationId]);
  const live = useRealtime(`private-org-${organizationId}`, ['booking.changed'], load);
  useEffect(() => {
    queueMicrotask(load);
  }, [load, pathname]);
  useEffect(() => {
    // Live again (or for the first time): catch up on events missed while not subscribed.
    if (live) {
      queueMicrotask(load);
      return;
    }
    const interval = setInterval(() => document.visibilityState === 'visible' && load(), 60_000);
    return () => clearInterval(interval);
  }, [live, load]);
  const count = attention?.count ?? 0;

  return (
    <DialogTrigger onOpenChange={(open) => open && load()}>
      <AriaButton
        aria-label={`${t('bell')}: ${t('bellCount', { count })}`}
        className="relative flex cursor-pointer items-center rounded-lg p-2 text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover focus-visible:outline-2"
      >
        <Bell01 className="size-5" aria-hidden="true" />
        {count > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex min-w-5 items-center justify-center rounded-full bg-error-solid px-1 text-xs font-semibold text-white tabular-nums">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </AriaButton>
      <Popover
        placement="bottom end"
        className="w-96 max-w-[calc(100vw-2rem)] rounded-lg bg-primary shadow-lg ring-1 ring-secondary_alt outline-none"
      >
        <Dialog aria-label={t('bell')} className="outline-none">
          {({ close }) => (
            <div className="flex flex-col">
              <h2 className="border-b border-secondary px-4 py-3 text-sm font-semibold text-primary">
                {isProvider ? t('providerTitle') : t('agencyTitle')}
              </h2>
              {!attention || attention.items.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-tertiary">{t('empty')}</p>
              ) : (
                <ul className="flex max-h-96 flex-col divide-y divide-secondary overflow-y-auto">
                  {attention.items.map((b) => (
                    <li key={b.id}>
                      <AriaLink
                        href={`/bookings/${b.id}`}
                        onPress={close}
                        className="flex flex-col gap-0.5 px-4 py-3 text-sm outline-focus-ring hover:bg-primary_hover focus-visible:outline-2 focus-visible:-outline-offset-2"
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-primary tabular-nums">{b.number}</span>
                          <span className="text-xs font-medium text-warning-primary">
                            {b.pendingChange ? t('changeRequest') : t('newRequest')}
                          </span>
                        </span>
                        <span className="text-tertiary">
                          {(b.pendingChange?.start ?? b.start).slice(0, 10).split('-').reverse().join('.')}{' '}
                          {(b.pendingChange?.start ?? b.start).slice(11)} · {b.activityName} ·{' '}
                          {isProvider ? b.agencyName : b.providerName}
                        </span>
                      </AriaLink>
                    </li>
                  ))}
                </ul>
              )}
              <AriaLink
                href="/bookings?status=PENDING"
                onPress={close}
                className="border-t border-secondary px-4 py-3 text-center text-sm font-semibold text-brand-secondary outline-focus-ring hover:bg-primary_hover focus-visible:outline-2"
              >
                {t('seeAll')}
                {attention && count > attention.items.length ? ` (${count})` : ''}
              </AriaLink>
            </div>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

/** "Yeni randevu": staff book directly; agencies start from the provider directory. */
export function NewBookingButton({ isProvider }: { isProvider: boolean }) {
  const t = useTranslations('topbar');
  return (
    <Button
      size="sm"
      href={isProvider ? '/bookings/new' : '/providers'}
      iconLeading={<Plus data-icon />}
      aria-label={t('newBooking')}
    >
      <span className={cx('sr-only xl:not-sr-only')}>{t('newBooking')}</span>
    </Button>
  );
}
