'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button } from '@/ui/components/base/buttons/button';
import { apiRequest } from './api-client';
import { OrganizationForm, defaultOrganizationValues, toRequestBody } from './organization-form';

export function CreateOrganizationForm({ canCancel }: { canCancel: boolean }) {
  const t = useTranslations('org.onboarding');
  const router = useRouter();
  const locale = useLocale();
  return (
    <OrganizationForm
      initial={defaultOrganizationValues(locale)}
      submitLabel={t('submit')}
      secondaryAction={
        canCancel ? (
          <Button color="secondary" size="lg" href="/">
            {t('cancel')}
          </Button>
        ) : undefined
      }
      onSubmit={async (values) => {
        const result = await apiRequest('/api/v1/organizations', { method: 'POST', body: toRequestBody(values) });
        if (!result.ok) return result;
        router.replace('/');
        router.refresh();
        return { ok: true };
      }}
    />
  );
}
