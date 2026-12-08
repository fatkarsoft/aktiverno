'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { apiRequest } from '@/features/organizations/api-client';
import { OrganizationForm, defaultOrganizationValues, toRequestBody } from '@/features/organizations/organization-form';
import { SetPasswordLinkBox } from '@/features/organizations/set-password-link';
import type { CreatedOrganization } from '@/modules/organizations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';

/** Platform admin: create an organization or agency with its first user (ADR-0012). */
export function AdminCreateOrganizationForm() {
  const t = useTranslations('admin.create');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [created, setCreated] = useState<{ name: string; result: CreatedOrganization } | null>(null);
  const [formKey, setFormKey] = useState(0);

  if (created) {
    const { result, name } = created;
    return (
      <div className="flex flex-col gap-6">
        <FormAlert tone="info">{t('done', { name })}</FormAlert>
        {result.setPasswordLink ? (
          <SetPasswordLinkBox link={result.setPasswordLink} name={ownerName} />
        ) : (
          <FormAlert tone="info">{t('existingOwner', { email: result.owner.email })}</FormAlert>
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            color="secondary"
            size="lg"
            onPress={() => {
              setCreated(null);
              setOwnerName('');
              setOwnerEmail('');
              setFormKey((k) => k + 1);
            }}
          >
            {t('another')}
          </Button>
          <Button size="lg" href={`/admin/organizations/${result.organizationId}`}>
            {t('open')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <OrganizationForm
      key={formKey}
      initial={defaultOrganizationValues()}
      kindEditable
      submitLabel={t('submit')}
      secondaryAction={
        <Button color="secondary" size="lg" href="/admin">
          {t('cancel')}
        </Button>
      }
      extraFields={
        <div className="flex flex-col gap-4 border-t border-secondary pt-5">
          <span className="text-sm font-semibold text-primary">{t('owner')}</span>
          <div className="grid gap-5 sm:grid-cols-2">
            <Input
              label={t('ownerName')}
              value={ownerName}
              onChange={setOwnerName}
              isRequired
              hideRequiredIndicator
              maxLength={120}
            />
            <Input
              label={t('ownerEmail')}
              type="email"
              value={ownerEmail}
              onChange={setOwnerEmail}
              isRequired
              hideRequiredIndicator
              maxLength={254}
              placeholder="ornek@sirket.com"
            />
          </div>
        </div>
      }
      onSubmit={async (values) => {
        const result = await apiRequest<CreatedOrganization>('/api/v1/admin/organizations', {
          method: 'POST',
          body: { ...toRequestBody(values, true), owner: { name: ownerName.trim(), email: ownerEmail.trim() } },
        });
        if (!result.ok) return result;
        setCreated({ name: values.name.trim(), result: result.data });
        return { ok: true };
      }}
    />
  );
}
