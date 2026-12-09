'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { cx } from '@/ui/utils/cx';

export type Preset = { key: 'last7' | 'thisMonth' | 'lastMonth' | 'next30' | 'thisYear'; from: string; to: string };

/**
 * Report controls (S12): tabs, period presets, an explicit period and (sales tab) the breakdown. Everything lives in
 * the URL; the page renders server-side.
 */
export function ReportControls({
  tab,
  tabs,
  from,
  to,
  presets,
  groupBy,
  groups,
}: {
  tab: string;
  tabs: { key: string; label: string }[];
  from: string;
  to: string;
  presets: Preset[];
  groupBy: string | null;
  groups: { value: string; label: string }[];
}) {
  const t = useTranslations('reports');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [range, setRange] = useState({ from, to });
  const [synced, setSynced] = useState(`${from}|${to}`);
  if (`${from}|${to}` !== synced) {
    setSynced(`${from}|${to}`);
    setRange({ from, to });
  }
  const href = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) next.set(k, v);
    return `${pathname}?${next.toString()}`;
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (range.from && range.to) router.push(href({ from: range.from, to: range.to }));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1 border-b border-secondary" role="tablist">
        {tabs.map((item) => (
          <Link
            key={item.key}
            role="tab"
            aria-selected={item.key === tab}
            href={href({ tab: item.key })}
            className={cx(
              '-mb-px border-b-2 px-3 py-2 text-sm font-semibold',
              item.key === tab
                ? 'border-brand text-brand-secondary'
                : 'border-transparent text-quaternary hover:text-secondary',
            )}
          >
            {item.label}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <Link
            key={p.key}
            href={href({ from: p.from, to: p.to })}
            className={cx(
              'rounded-md px-3 py-1.5 text-sm font-semibold',
              p.from === from && p.to === to
                ? 'bg-brand-primary text-brand-secondary'
                : 'text-quaternary ring-1 ring-secondary hover:bg-primary_hover hover:text-secondary',
            )}
          >
            {t(`presets.${p.key}`)}
          </Link>
        ))}
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <Input
          className="w-full sm:w-44"
          size="sm"
          type="date"
          label={t('from')}
          value={range.from}
          onChange={(value) => setRange((r) => ({ ...r, from: value }))}
        />
        <Input
          className="w-full sm:w-44"
          size="sm"
          type="date"
          label={t('to')}
          value={range.to}
          onChange={(value) => setRange((r) => ({ ...r, to: value }))}
        />
        <Button type="submit" size="sm" color="secondary">
          {t('apply')}
        </Button>
        {groupBy && (
          <NativeSelect
            className="w-full sm:ml-auto sm:w-56"
            size="sm"
            label={t('groupBy')}
            value={groupBy}
            onChange={(e) => router.push(href({ groupBy: e.target.value }))}
            options={groups}
          />
        )}
      </form>
    </div>
  );
}
