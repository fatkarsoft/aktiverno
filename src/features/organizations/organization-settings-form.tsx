'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from './api-client';
import { OrganizationForm, toRequestBody, type OrganizationFormValues } from './organization-form';

export function OrganizationSettingsForm({
  organizationId,
  initial,
  canEdit,
}: {
  organizationId: string;
  initial: OrganizationFormValues;
  canEdit: boolean;
}) {
  const t = useTranslations('org.settings');
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  return (
    <div className="flex flex-col gap-6">
      {!canEdit && <FormAlert tone="info">{t('readOnly')}</FormAlert>}
      {saved && <FormAlert tone="info">{t('saved')}</FormAlert>}
      <OrganizationForm
        initial={initial}
        readOnly={!canEdit}
        submitLabel={t('save')}
        onSubmit={async (values) => {
          setSaved(false);
          // Bound to the organization shown: if another tab switched organizations, the server answers 412.
          const result = await apiRequest('/api/v1/organization', {
            method: 'PATCH',
            body: toRequestBody(values, false),
            headers: { 'x-organization-id': organizationId },
          });
          if (!result.ok) {
            if (result.problem.status === 412) router.refresh();
            return result;
          }
          setSaved(true);
          router.refresh();
          return { ok: true };
        }}
      />
    </div>
  );
}
