'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { RadioButton, RadioGroup } from '@/ui/components/base/radio-buttons/radio-buttons';
import { invalidFields, type Problem } from './api-client';

export type OrganizationKind = 'PROVIDER' | 'AGENCY';

export type OrganizationFormValues = {
  name: string;
  legalName: string;
  kind: OrganizationKind;
  taxNumber: string;
  contactEmail: string;
  contactPhone: string;
};

export const defaultOrganizationValues = (): OrganizationFormValues => ({
  name: '',
  legalName: '',
  kind: 'PROVIDER',
  taxNumber: '',
  contactEmail: '',
  contactPhone: '',
});

/** Form values → API body: optional empty strings become null; `kind` is sent only when creating. */
export const toRequestBody = ({ kind, ...values }: OrganizationFormValues, includeKind: boolean) => ({
  ...values,
  ...(includeKind ? { kind } : {}),
  taxNumber: values.taxNumber.trim() || null,
  contactEmail: values.contactEmail.trim() || null,
  contactPhone: values.contactPhone.trim() || null,
});

/** Organization profile form shared by onboarding (create) and settings (update). */
export function OrganizationForm({
  initial,
  submitLabel,
  readOnly = false,
  kindEditable = false,
  onSubmit,
  secondaryAction,
  extraFields,
}: {
  initial: OrganizationFormValues;
  submitLabel: string;
  readOnly?: boolean;
  /** The kind is chosen once, at creation; afterwards it is shown read-only. */
  kindEditable?: boolean;
  onSubmit: (values: OrganizationFormValues) => Promise<{ ok: true } | { ok: false; problem: Problem }>;
  secondaryAction?: React.ReactNode;
  /** Additional inputs rendered after the profile fields (e.g. the first user in the admin create form). */
  extraFields?: React.ReactNode;
}) {
  const t = useTranslations('org');
  const [values, setValues] = useState(initial);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const invalid = problem ? invalidFields(problem) : new Set<string>();

  // Editing clears server-side field errors: React Aria blocks native submission while a field is invalid.
  const set = <K extends keyof OrganizationFormValues>(key: K, value: OrganizationFormValues[K]) => {
    setProblem(null);
    setValues((current) => ({ ...current, [key]: value }));
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setProblem(null);
    try {
      const result = await onSubmit(values);
      if (!result.ok) setProblem(result.problem);
    } catch {
      setProblem({ status: 0 });
    } finally {
      setPending(false);
    }
  };

  const errorText = problem
    ? problem.status === 422
      ? t('errors.validation')
      : problem.status === 412
        ? t('errors.organizationChanged')
        : problem.status === 409
          ? t('errors.userHasOrganization')
          : problem.status === 403
            ? t('errors.forbidden')
            : t('errors.generic')
    : null;

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      {errorText && <FormAlert>{errorText}</FormAlert>}
      <fieldset disabled={readOnly} className="flex flex-col gap-5">
        <Input
          label={t('form.name')}
          placeholder={t('form.namePlaceholder')}
          hint={t('form.nameHint')}
          value={values.name}
          onChange={(v) => set('name', v)}
          isRequired
          hideRequiredIndicator
          isInvalid={invalid.has('name')}
          isDisabled={readOnly}
          maxLength={120}
        />
        <Input
          label={t('form.legalName')}
          placeholder={t('form.legalNamePlaceholder')}
          value={values.legalName}
          onChange={(v) => set('legalName', v)}
          isRequired
          hideRequiredIndicator
          isInvalid={invalid.has('legalName')}
          isDisabled={readOnly}
          maxLength={200}
        />
        <div className="flex flex-col gap-3">
          <span id="kind-label" className="text-sm font-medium text-secondary">
            {t('form.kind')}
          </span>
          <RadioGroup
            aria-labelledby="kind-label"
            value={values.kind}
            onChange={(value) => set('kind', value as OrganizationKind)}
            isDisabled={readOnly || !kindEditable}
            size="md"
          >
            {(['PROVIDER', 'AGENCY'] as const).map((kind) => (
              <RadioButton key={kind} value={kind} label={t(`kinds.${kind}`)} hint={t(`kindHints.${kind}`)} />
            ))}
          </RadioGroup>
          {!kindEditable && <span className="text-sm text-tertiary">{t('form.kindFixed')}</span>}
        </div>
        <Input
          label={t('form.taxNumber')}
          value={values.taxNumber}
          onChange={(v) => set('taxNumber', v)}
          isInvalid={invalid.has('taxNumber')}
          isDisabled={readOnly}
          maxLength={40}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label={t('form.contactEmail')}
            type="email"
            value={values.contactEmail}
            onChange={(v) => set('contactEmail', v)}
            isInvalid={invalid.has('contactEmail')}
            isDisabled={readOnly}
            maxLength={254}
          />
          <Input
            label={t('form.contactPhone')}
            type="tel"
            value={values.contactPhone}
            onChange={(v) => set('contactPhone', v)}
            isInvalid={invalid.has('contactPhone')}
            isDisabled={readOnly}
            maxLength={40}
          />
        </div>
        {extraFields}
      </fieldset>
      {!readOnly && (
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          {secondaryAction}
          <Button type="submit" size="lg" isLoading={pending} showTextWhileLoading>
            {submitLabel}
          </Button>
        </div>
      )}
    </form>
  );
}
