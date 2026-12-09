'use client';

import { SearchLg } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';

type Option = { id: string; name: string };

/**
 * Filter bar of booking lists and the calendar (S10): activity (providers), the other party (agencies for providers,
 * providers for agencies), status (calendar) and a text search (list). Updates the URL; the page re-renders server-side.
 */
export function BookingFilters({
  activities,
  parties,
  isAgency,
  showStatus = false,
  showSearch = false,
}: {
  activities: Option[] | null;
  parties: Option[];
  isAgency: boolean;
  showStatus?: boolean;
  showSearch?: boolean;
}) {
  const t = useTranslations('filters');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  // The input follows the URL, also on back/forward (the component stays mounted across same-page navigations).
  const urlQ = params.get('q') ?? '';
  const [q, setQ] = useState(urlQ);
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    setQ(urlQ);
  }

  const go = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    next.delete('cursor'); // a new filter starts at the first page
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const s = next.toString();
    router.push(s ? `${pathname}?${s}` : pathname);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    go({ q: q.trim().length >= 2 ? q.trim() : '' });
  };
  const active = ['activityId', 'partyId', 'status', 'q'].some((k) => params.get(k));

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      {activities && (
        <NativeSelect
          className="w-full sm:w-56"
          size="sm"
          label={t('activity')}
          value={params.get('activityId') ?? ''}
          onChange={(e) => go({ activityId: e.target.value })}
          options={[
            { value: '', label: t('allActivities') },
            ...activities.map((a) => ({ value: a.id, label: a.name })),
          ]}
        />
      )}
      <NativeSelect
        className="w-full sm:w-56"
        size="sm"
        label={isAgency ? t('provider') : t('agency')}
        value={params.get('partyId') ?? ''}
        onChange={(e) => go({ partyId: e.target.value })}
        options={[
          { value: '', label: t('allParties') },
          ...(isAgency ? [] : [{ value: 'direct', label: t('direct') }]),
          ...parties.map((p) => ({ value: p.id, label: p.name })),
        ]}
      />
      {showStatus && (
        <NativeSelect
          className="w-full sm:w-56"
          size="sm"
          label={t('status')}
          value={params.get('status') ?? ''}
          onChange={(e) => go({ status: e.target.value })}
          options={[
            { value: '', label: t('activeStatuses') },
            ...(['PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW', 'CANCELLED'] as const).map((s) => ({
              value: s,
              label: t(`statuses.${s}`),
            })),
          ]}
        />
      )}
      {showSearch && (
        <div className="flex w-full items-end gap-2 sm:w-auto">
          <Input
            className="w-full sm:w-64"
            size="sm"
            label={t('search')}
            placeholder={t('searchPlaceholder')}
            icon={SearchLg}
            value={q}
            onChange={setQ}
            maxLength={60}
          />
          <Button type="submit" size="sm" color="secondary">
            {t('apply')}
          </Button>
        </div>
      )}
      {active && (
        <Button
          size="sm"
          color="link-gray"
          onPress={() => {
            setQ('');
            go({ activityId: '', partyId: '', status: '', q: '' });
          }}
        >
          {t('clear')}
        </Button>
      )}
    </form>
  );
}
