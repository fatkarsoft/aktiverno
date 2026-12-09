import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { AdminFilters } from '@/features/admin/admin-filters';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { adminListUsers } from '@/modules/organizations';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { LinkRow } from '@/features/shared/link-row';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('admin.users'))('title') };
}

type Search = { q?: string | string[]; status?: string | string[]; cursor?: string | string[] };
const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : undefined);
const STATUSES = ['active', 'blocked', 'admin'] as const;

/** Every account across organizations (SPR-011-T001). `?q` searches name/email, `?status` filters, `?cursor` pages. */
export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const t = await getTranslations('admin');
  const tOrg = await getTranslations('org');
  const format = await getFormatter();
  const ctx = await requirePlatformAdminPage();
  const query = await searchParams;
  const q = one(query.q)?.trim();
  const status = STATUSES.find((s) => s === one(query.status));
  const cursor = one(query.cursor);
  const filter = { ...(q && q.length >= 2 ? { q: q.slice(0, 100) } : {}), ...(status ? { status } : {}) };
  const page = await adminListUsers(ctx, { ...filter, limit: 50, ...(cursor ? { cursor } : {}) }).catch(() =>
    // A stale or edited cursor: show the first page instead of an error page.
    adminListUsers(ctx, { ...filter, limit: 50 }),
  );
  const href = (next?: string) => {
    const search = new URLSearchParams(filter);
    if (next) search.set('cursor', next);
    const s = search.toString();
    return s ? `/admin/users?${s}` : '/admin/users';
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('users.title')}</h1>
        <p className="text-md text-tertiary">{t('users.subtitle')}</p>
      </div>
      <AdminFilters
        fields={[
          {
            type: 'text',
            key: 'q',
            label: t('users.search'),
            placeholder: t('users.searchPlaceholder'),
            search: true,
          },
          {
            type: 'select',
            key: 'status',
            label: t('users.status'),
            options: [
              { value: '', label: t('users.allStatuses') },
              ...STATUSES.map((s) => ({ value: s, label: t(`users.statuses.${s}`) })),
            ],
          },
        ]}
      />
      <section className="overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
        {page.data.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-tertiary">{t('users.empty')}</p>
        ) : (
          <table className="w-full table-fixed text-left text-sm">
            <thead className="border-b border-secondary bg-secondary_subtle text-xs font-medium text-tertiary">
              <tr>
                <th className="px-4 py-3 md:px-6">{t('users.name')}</th>
                <th className="hidden px-6 py-3 md:table-cell">{t('users.organization')}</th>
                <th className="hidden px-6 py-3 xl:table-cell">{t('users.created')}</th>
                <th className="w-36 px-4 py-3 md:w-44 md:px-6">{t('users.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-secondary">
              {page.data.map((u) => (
                <LinkRow key={u.userId} href={`/admin/users/${u.userId}`}>
                  <td className="px-4 py-4 md:px-6">
                    <Link href={`/admin/users/${u.userId}`} className="flex min-w-0 flex-col hover:underline">
                      <span className="truncate font-semibold text-primary">{u.name}</span>
                      <span className="truncate text-tertiary">{u.email}</span>
                    </Link>
                  </td>
                  <td className="hidden px-6 py-4 text-secondary md:table-cell">
                    {u.memberships.length === 0
                      ? '—'
                      : u.memberships.map((m) => (
                          <span key={m.organizationId} className="block truncate">
                            {m.name} · {m.role ? tOrg(`roles.${m.role}`) : '—'}
                          </span>
                        ))}
                  </td>
                  <td className="hidden px-6 py-4 text-secondary xl:table-cell">
                    {format.dateTime(new Date(u.createdAt), { dateStyle: 'medium' })}
                  </td>
                  <td className="px-4 py-4 md:px-6">
                    <div className="flex flex-wrap gap-1">
                      {u.isPlatformAdmin && (
                        <Badge color="brand" size="sm">
                          {t('users.statuses.admin')}
                        </Badge>
                      )}
                      {u.blocked ? (
                        <Badge color="error" size="sm">
                          {t('users.statuses.blocked')}
                        </Badge>
                      ) : !u.passwordSet ? (
                        <Badge color="warning" size="sm">
                          {t('detail.passwordPending')}
                        </Badge>
                      ) : (
                        <Badge color="success" size="sm">
                          {t('users.statuses.active')}
                        </Badge>
                      )}
                    </div>
                  </td>
                </LinkRow>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {(cursor || page.nextCursor) && (
        <div className="flex justify-end gap-2">
          {cursor && (
            <Button size="sm" color="secondary" href={href()}>
              {t('firstPage')}
            </Button>
          )}
          {page.nextCursor && (
            <Button size="sm" color="secondary" href={href(page.nextCursor)}>
              {t('nextPage')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
