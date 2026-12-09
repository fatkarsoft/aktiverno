import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuditTable } from '@/features/admin/audit-table';
import { AdminFilters } from '@/features/admin/admin-filters';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { adminAuditQuerySchema, adminOrganizationOptions, adminSearchAudit } from '@/modules/organizations';
import { isAppError } from '@/shared/errors';
import { Button } from '@/ui/components/base/buttons/button';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('admin.audit'))('title') };
}

const CATEGORIES = [
  'booking.',
  'activity.',
  'session.',
  'schedule.',
  'resource_',
  'member.',
  'organization.',
  'user.',
  'support.',
  'platform.',
] as const;
const KEYS = [
  'organizationId',
  'actorUserId',
  'actorType',
  'action',
  'targetType',
  'targetId',
  'from',
  'to',
  'views',
] as const;

/** The platform audit log, newest first (SPR-011-T002, FR-ADM-03). Every view is itself audited. */
export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations('admin.audit');
  const ctx = await requirePlatformAdminPage();
  const query = await searchParams;
  const raw = Object.fromEntries(
    KEYS.flatMap((k) => (typeof query[k] === 'string' && query[k] ? [[k, query[k]]] : [])),
  ) as Record<string, string>;
  const parsed = adminAuditQuerySchema.safeParse(raw);
  const filter = parsed.success ? parsed.data : { limit: 50 };
  const cursor = typeof query.cursor === 'string' ? query.cursor : undefined;
  const [organizations, page] = await Promise.all([
    adminOrganizationOptions(ctx),
    // Filters were validated above (invalid ones fall back to no filter); only a stale or edited cursor is retried.
    adminSearchAudit(ctx, { ...filter, ...(cursor ? { cursor } : {}) }).catch((error: unknown) => {
      if (cursor && isAppError(error) && error.code === 'VALIDATION_FAILED') return adminSearchAudit(ctx, filter);
      throw error;
    }),
  ]);
  const href = (next?: string) => {
    const search = new URLSearchParams(
      Object.fromEntries(KEYS.flatMap((k) => (typeof query[k] === 'string' && query[k] ? [[k, query[k]]] : []))),
    );
    if (next) search.set('cursor', next);
    const s = search.toString();
    return s ? `/admin/audit?${s}` : '/admin/audit';
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
        <p className="text-md text-tertiary">{t('subtitle')}</p>
      </div>
      <AdminFilters
        alsoClear={['actorUserId', 'targetType', 'targetId']}
        fields={[
          {
            type: 'select',
            key: 'organizationId',
            label: t('organization'),
            options: [
              { value: '', label: t('allOrganizations') },
              ...organizations.map((o) => ({ value: o.id, label: o.name })),
            ],
          },
          {
            type: 'select',
            key: 'action',
            label: t('category'),
            options: [
              { value: '', label: t('allCategories') },
              ...CATEGORIES.map((c) => ({ value: c, label: t(`categories.${c.replace(/[._]$/, '') as 'booking'}`) })),
            ],
          },
          {
            type: 'select',
            key: 'actorType',
            label: t('actorType'),
            options: [
              { value: '', label: t('allActors') },
              ...(['USER', 'PLATFORM_ADMIN', 'SYSTEM'] as const).map((a) => ({ value: a, label: t(`actors.${a}`) })),
            ],
          },
          { type: 'date', key: 'from', label: t('from') },
          { type: 'date', key: 'to', label: t('to') },
          {
            type: 'select',
            key: 'views',
            label: t('views'),
            options: [
              { value: '', label: t('viewsHidden') },
              { value: 'true', label: t('viewsShown') },
            ],
          },
        ]}
      />
      {(raw.actorUserId || raw.targetId) && <p className="text-sm text-tertiary">{t('narrowed')}</p>}
      <AuditTable entries={page.data} empty={t('empty')} />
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
