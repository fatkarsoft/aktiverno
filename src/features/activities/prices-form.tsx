'use client';

import { Plus, Trash01 } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import type { ActivityView, PriceRow, PriceTableView } from '@/modules/catalog/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { useActivityAction } from './use-activity-action';

/** "1.250,50" / "1250.5" / "1250" → minor units; null when empty; NaN when not a number. */
export function parseLira(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  // Turkish: "." groups thousands, "," is the decimal separator. Without a comma, "1.250" is thousands, "1250.5" decimal.
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(trimmed)
      ? trimmed.replace(/\./g, '')
      : trimmed;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  return Math.round(Number(normalized) * 100);
}

export const formatLira = (minor: number) =>
  (minor / 100).toLocaleString('tr-TR', { minimumFractionDigits: minor % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 });

type Period = { validFrom: string; validTo: string; amounts: Record<string, string> };

/** Base prices of an activity in TRY (SPR-005-T003): a default per category (or per resource) and optional seasons. */
export function PricesForm({
  url,
  headers,
  activity,
  table,
  canManage,
}: {
  url: string;
  headers: Record<string, string>;
  activity: ActivityView;
  table: PriceTableView;
  canManage: boolean;
}) {
  const t = useTranslations('activities.prices');
  const action = useActivityAction();
  const [saved, setSaved] = useState(false);
  const [invalid, setInvalid] = useState<'amount' | 'dates' | null>(null);
  // Columns: one per participant category, or a single per-resource price ('' key ↔ null code).
  const columns =
    activity.bookingUnit === 'RESOURCE'
      ? [{ key: '', label: t('perResource') }]
      : activity.categories.map((c) => ({ key: c.code, label: c.name }));
  const amountOf = (rows: PriceRow[], key: string) => {
    const row = rows.find((r) => (r.categoryCode ?? '') === key);
    return row ? formatLira(row.amountMinor) : '';
  };
  const [defaults, setDefaults] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      columns.map((c) => [
        c.key,
        amountOf(
          table.prices.filter((p) => p.validFrom === null),
          c.key,
        ),
      ]),
    ),
  );
  const [periods, setPeriods] = useState<Period[]>(() => {
    const byPeriod = new Map<string, PriceRow[]>();
    for (const p of table.prices.filter((p) => p.validFrom !== null)) {
      const k = `${p.validFrom}|${p.validTo}`;
      byPeriod.set(k, [...(byPeriod.get(k) ?? []), p]);
    }
    return [...byPeriod.entries()].map(([k, rows]) => {
      const [validFrom = '', validTo = ''] = k.split('|');
      return { validFrom, validTo, amounts: Object.fromEntries(columns.map((c) => [c.key, amountOf(rows, c.key)])) };
    });
  });
  const touched = () => {
    setSaved(false);
    setInvalid(null);
    action.clearError();
  };

  const save = async () => {
    const rows: PriceRow[] = [];
    const push = (key: string, text: string, validFrom: string | null, validTo: string | null) => {
      const amountMinor = parseLira(text);
      if (amountMinor === null) return true;
      if (Number.isNaN(amountMinor)) return false;
      rows.push({ categoryCode: key === '' ? null : key, validFrom, validTo, amountMinor });
      return true;
    };
    let ok = columns.every((c) => push(c.key, defaults[c.key] ?? '', null, null));
    for (const period of periods.filter((p) => columns.some((c) => (p.amounts[c.key] ?? '').trim() !== '')))
      ok =
        columns.every((c) =>
          push(c.key, period.amounts[c.key] ?? '', period.validFrom || null, period.validTo || null),
        ) && ok;
    if (!ok) return setInvalid('amount');
    // A season with amounts needs both dates; otherwise it would be saved as a year-round default.
    const undated = periods.some(
      (p) => (!p.validFrom || !p.validTo) && columns.some((c) => (p.amounts[c.key] ?? '').trim() !== ''),
    );
    if (undated) return setInvalid('dates');
    setSaved(false);
    if (await action.run(() => apiRequest(`${url}/prices`, { method: 'PUT', body: { prices: rows }, headers })))
      setSaved(true);
  };

  if (columns.length === 0) {
    return (
      <section className="flex flex-col gap-2 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
        <h2 className="text-md font-semibold text-primary">{t('title')}</h2>
        <FormAlert tone="info">{t('noCategories')}</FormAlert>
      </section>
    );
  }

  const grid = { gridTemplateColumns: `repeat(${columns.length}, minmax(8rem, 1fr))` };
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-primary p-4 shadow-xs md:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-md font-semibold text-primary">{t('title')}</h2>
        <p className="text-sm text-tertiary">{t('hint')}</p>
      </div>
      {table.missing.length > 0 && <FormAlert tone="info">{t('missing')}</FormAlert>}
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-secondary">{t('defaults')}</span>
        <div className="grid gap-3" style={grid}>
          {columns.map((c) => (
            <Input
              key={c.key}
              label={c.label}
              inputMode="decimal"
              placeholder="0"
              value={defaults[c.key] ?? ''}
              isDisabled={!canManage}
              onChange={(v) => {
                touched();
                setDefaults((d) => ({ ...d, [c.key]: v }));
              }}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <span className="text-sm font-medium text-secondary">{t('seasons')}</span>
        {periods.length === 0 && <p className="text-sm text-tertiary">{t('noSeasons')}</p>}
        {periods.map((period, index) => {
          const update = (patch: Partial<Period>) => {
            touched();
            setPeriods((list) => list.map((p, i) => (i === index ? { ...p, ...patch } : p)));
          };
          return (
            <div key={index} className="flex flex-col gap-3 rounded-lg border border-secondary p-3">
              <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <Input
                  label={t('from')}
                  type="date"
                  value={period.validFrom}
                  isDisabled={!canManage}
                  onChange={(validFrom) => update({ validFrom })}
                />
                <Input
                  label={t('to')}
                  type="date"
                  value={period.validTo}
                  isDisabled={!canManage}
                  onChange={(validTo) => update({ validTo })}
                />
                {canManage && (
                  <Button
                    color="tertiary"
                    size="md"
                    iconLeading={Trash01}
                    aria-label={t('removeSeason')}
                    onPress={() => {
                      touched();
                      setPeriods((list) => list.filter((_, i) => i !== index));
                    }}
                  />
                )}
              </div>
              <div className="grid gap-3" style={grid}>
                {columns.map((c) => (
                  <Input
                    key={c.key}
                    label={c.label}
                    inputMode="decimal"
                    placeholder={t('sameAsDefault')}
                    value={period.amounts[c.key] ?? ''}
                    isDisabled={!canManage}
                    onChange={(v) => update({ amounts: { ...period.amounts, [c.key]: v } })}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {invalid && <FormAlert>{t(invalid === 'amount' ? 'invalidAmount' : 'seasonDatesMissing')}</FormAlert>}
      {action.error && <FormAlert>{action.error}</FormAlert>}
      {saved && <FormAlert tone="info">{t('saved')}</FormAlert>}
      {canManage && (
        <div className="flex flex-wrap justify-between gap-3">
          <Button
            size="md"
            color="secondary"
            iconLeading={Plus}
            onPress={() => {
              touched();
              setPeriods((list) => [...list, { validFrom: '', validTo: '', amounts: {} }]);
            }}
          >
            {t('addSeason')}
          </Button>
          <Button size="md" isLoading={action.busy} showTextWhileLoading onPress={() => void save()}>
            {t('save')}
          </Button>
        </div>
      )}
    </section>
  );
}
