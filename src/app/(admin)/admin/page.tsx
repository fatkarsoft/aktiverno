import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { adminListOrganizations } from '@/modules/organizations';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('admin.list'))('title') };
}

export default async function AdminHomePage() {
  const t = await getTranslations('admin');
  const tOrg = await getTranslations('org');
  const format = await getFormatter();
  const ctx = await requirePlatformAdminPage();
  const organizations = await adminListOrganizations(ctx);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-display-xs font-semibold text-primary">{t('list.title')}</h1>
          <p className="text-md text-tertiary">{t('list.subtitle')}</p>
        </div>
        <Button size="md" href="/admin/organizations/new">
          {t('list.create')}
        </Button>
      </div>
      <section className="overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
        {organizations.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-tertiary">{t('list.empty')}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-secondary bg-secondary_subtle text-xs font-medium text-tertiary">
              <tr>
                <th className="px-6 py-3">{t('list.name')}</th>
                <th className="px-6 py-3">{t('list.kind')}</th>
                <th className="hidden px-6 py-3 md:table-cell">{t('list.owners')}</th>
                <th className="hidden px-6 py-3 sm:table-cell">{t('list.members')}</th>
                <th className="hidden px-6 py-3 lg:table-cell">{t('list.created')}</th>
                <th className="px-6 py-3">{t('list.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-secondary">
              {organizations.map((o) => (
                <tr key={o.organizationId} className="hover:bg-primary_hover">
                  <td className="px-6 py-4 font-semibold text-primary">
                    <Link href={`/admin/organizations/${o.organizationId}`} className="hover:underline">
                      {o.name}
                    </Link>
                  </td>
                  <td className="px-6 py-4 text-secondary">{tOrg(`kinds.${o.kind}`)}</td>
                  <td className="hidden px-6 py-4 text-secondary md:table-cell">
                    {o.owners.map((owner) => owner.email).join(', ') || '—'}
                  </td>
                  <td className="hidden px-6 py-4 text-secondary sm:table-cell">{o.memberCount}</td>
                  <td className="hidden px-6 py-4 text-secondary lg:table-cell">
                    {format.dateTime(new Date(o.createdAt), { dateStyle: 'medium' })}
                  </td>
                  <td className="px-6 py-4">
                    <Badge color={o.status === 'ACTIVE' ? 'success' : 'error'} size="sm">
                      {t(`status.${o.status}`)}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
