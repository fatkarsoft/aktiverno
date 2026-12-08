'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from './api-client';
import { OrganizationForm, toRequestBody, type OrganizationFormValues } from './organization-form';

export function OrganizationSettingsForm({ initial, canEdit }: { initial: OrganizationFormValues; canEdit: boolean }) {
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
          const result = await apiRequest('/api/v1/organization', { method: 'PATCH', body: toRequestBody(values) });
          if (!result.ok) return result;
          setSaved(true);
          router.refresh();
          return { ok: true };
        }}
      />
    </div>
  );
}
