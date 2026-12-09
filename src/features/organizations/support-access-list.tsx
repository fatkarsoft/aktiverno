import { getFormatter, getTranslations } from 'next-intl/server';
import type { SupportAccessView } from '@/modules/organizations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';

/** Support accesses (Q-13, SPR-011-T003): who from Aktiverno looked, when, for how long and why. */
export async function SupportAccessList({ accesses, empty }: { accesses: SupportAccessView[]; empty: string }) {
  const t = await getTranslations('support');
  const format = await getFormatter();
  const at = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });
  if (accesses.length === 0) return <p className="text-sm text-tertiary">{empty}</p>;
  return (
    <ul className="flex flex-col divide-y divide-secondary">
      {accesses.map((a) => (
        <li key={a.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-primary">{a.admin ?? t('unknownAdmin')}</span>
            {a.active && (
              <Badge color="warning" size="sm">
                {t('active')}
              </Badge>
            )}
          </div>
          <span className="text-sm text-secondary">{a.reason}</span>
          <span className="text-xs text-tertiary">
            {t('window', { start: at(a.startedAt), end: at(a.endedAt ?? a.expiresAt) })}
            {a.endedAt ? ` · ${t('endedEarly')}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}
