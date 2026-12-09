import { getFormatter, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import type { AdminAuditEntry } from '@/modules/organizations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';

const show = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

/** Audit entries for the platform audit viewer (SPR-011-T002): one row per entry, changes behind a disclosure. */
export async function AuditTable({ entries, empty }: { entries: AdminAuditEntry[]; empty: string }) {
  const t = await getTranslations('admin.audit');
  const format = await getFormatter();
  const label = (action: string) => {
    const key = `actions.${action}` as 'actions.booking.created';
    return t.has(key) ? t(key) : action;
  };
  if (entries.length === 0) {
    return (
      <p className="rounded-xl border border-secondary bg-primary px-6 py-10 text-center text-sm text-tertiary shadow-xs">
        {empty}
      </p>
    );
  }
  return (
    <section className="overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
      <ul className="divide-y divide-secondary">
        {entries.map((e) => {
          const changes = e.changes ? Object.entries(e.changes) : [];
          return (
            <li
              key={e.id}
              className="grid gap-2 px-4 py-3 md:px-6 lg:grid-cols-[11rem_minmax(0,1fr)_minmax(0,14rem)_minmax(0,14rem)] lg:items-start lg:gap-4"
            >
              <time dateTime={e.occurredAt} className="text-sm text-tertiary tabular-nums">
                {format.dateTime(new Date(e.occurredAt), { dateStyle: 'short', timeStyle: 'medium' })}
              </time>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-semibold text-primary">{label(e.action)}</span>
                <span className="truncate font-mono text-xs text-quaternary">
                  {e.action} · {e.target.type}
                  {e.target.id !== '*' ? ` ${e.target.id}` : ''}
                </span>
                {changes.length > 0 && (
                  <details className="text-xs text-tertiary">
                    <summary className="cursor-pointer font-semibold text-secondary">{t('details')}</summary>
                    <dl className="mt-2 grid gap-1">
                      {changes.map(([key, value]) => (
                        <div key={key} className="flex min-w-0 gap-2">
                          <dt className="shrink-0 font-semibold">{key}</dt>
                          <dd className="min-w-0 break-all">{show(value)}</dd>
                        </div>
                      ))}
                      {e.ip && (
                        <div className="flex gap-2">
                          <dt className="font-semibold">IP</dt>
                          <dd>{e.ip}</dd>
                        </div>
                      )}
                    </dl>
                  </details>
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-1 text-sm">
                {e.actor ? (
                  <Link href={`/admin/users/${e.actor.userId}`} className="truncate text-secondary hover:underline">
                    {e.actor.name}
                  </Link>
                ) : (
                  <span className="text-tertiary">—</span>
                )}
                <span>
                  <Badge color={e.actorType === 'PLATFORM_ADMIN' ? 'brand' : 'gray'} size="sm">
                    {t(`actors.${e.actorType}`)}
                  </Badge>
                </span>
              </div>
              <div className="min-w-0 text-sm">
                {e.organization ? (
                  <Link
                    href={`/admin/organizations/${e.organization.organizationId}`}
                    className="truncate text-secondary hover:underline"
                  >
                    {e.organization.name}
                  </Link>
                ) : (
                  <span className="text-tertiary">{t('platform')}</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
