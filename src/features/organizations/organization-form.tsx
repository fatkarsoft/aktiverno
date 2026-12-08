'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState, type FormEvent } from 'react';
import { FormAlert } from '@/features/auth/auth-card';
import { Button } from '@/ui/components/base/buttons/button';
import { Checkbox } from '@/ui/components/base/checkbox/checkbox';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';
import { invalidFields, type Problem } from './api-client';

export type OrganizationFormValues = {
  name: string;
  legalName: string;
  capabilities: ('OPERATOR' | 'PARTNER')[];
  country: string;
  timeZone: string;
  defaultCurrency: 'TRY' | 'EUR' | 'USD';
  defaultLocale: 'tr' | 'en';
  taxNumber: string;
  contactEmail: string;
  contactPhone: string;
};

export const defaultOrganizationValues = (locale: 'tr' | 'en'): OrganizationFormValues => ({
  name: '',
  legalName: '',
  capabilities: [],
  country: 'TR',
  timeZone: 'Europe/Istanbul',
  defaultCurrency: 'TRY',
  defaultLocale: locale,
  taxNumber: '',
  contactEmail: '',
  contactPhone: '',
});

/** Form values → API body: optional empty strings become null. */
export const toRequestBody = (values: OrganizationFormValues) => ({
  ...values,
  country: values.country.trim().toUpperCase(),
  taxNumber: values.taxNumber.trim() || null,
  contactEmail: values.contactEmail.trim() || null,
  contactPhone: values.contactPhone.trim() || null,
});

/** Organization profile form shared by onboarding (create) and settings (update). */
export function OrganizationForm({
  initial,
  submitLabel,
  readOnly = false,
  onSubmit,
  secondaryAction,
}: {
  initial: OrganizationFormValues;
  submitLabel: string;
  readOnly?: boolean;
  onSubmit: (values: OrganizationFormValues) => Promise<{ ok: true } | { ok: false; problem: Problem }>;
  secondaryAction?: React.ReactNode;
}) {
  const t = useTranslations('org');
  const [values, setValues] = useState(initial);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [capabilitiesMissing, setCapabilitiesMissing] = useState(false);
  const invalid = problem ? invalidFields(problem) : new Set<string>();
  // The stored zone stays selectable even if this browser's list does not contain it (e.g. `UTC`, aliases).
  const timeZones = useMemo(() => {
    const zones = Intl.supportedValuesOf('timeZone');
    return (zones.includes(initial.timeZone) ? zones : [initial.timeZone, ...zones]).map((zone) => ({
      label: zone,
      value: zone,
    }));
  }, [initial.timeZone]);

  // Editing clears server-side field errors: React Aria blocks native submission while a field is invalid.
  const set = <K extends keyof OrganizationFormValues>(key: K, value: OrganizationFormValues[K]) => {
    setProblem(null);
    setValues((current) => ({ ...current, [key]: value }));
  };
  const toggleCapability = (capability: 'OPERATOR' | 'PARTNER', on: boolean) => {
    setCapabilitiesMissing(false);
    set(
      'capabilities',
      on ? [...values.capabilities, capability] : values.capabilities.filter((c) => c !== capability),
    );
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (values.capabilities.length === 0) return setCapabilitiesMissing(true);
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
        <div className="flex flex-col gap-3" role="group" aria-labelledby="capabilities-label">
          <span id="capabilities-label" className="text-sm font-medium text-secondary">
            {t('form.capabilities')}
          </span>
          {(['OPERATOR', 'PARTNER'] as const).map((capability) => (
            <Checkbox
              key={capability}
              size="md"
              label={t(`capabilities.${capability}`)}
              hint={t(capability === 'OPERATOR' ? 'form.operatorHint' : 'form.partnerHint')}
              isSelected={values.capabilities.includes(capability)}
              onChange={(on) => toggleCapability(capability, on)}
              isDisabled={readOnly}
            />
          ))}
          <span
            className={
              capabilitiesMissing || invalid.has('capabilities')
                ? 'text-sm text-error-primary'
                : 'text-sm text-tertiary'
            }
          >
            {capabilitiesMissing ? t('form.capabilitiesRequired') : t('form.capabilitiesHint')}
          </span>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label={t('form.country')}
            value={values.country}
            onChange={(v) => set('country', v.toUpperCase().slice(0, 2))}
            isRequired
            hideRequiredIndicator
            isInvalid={invalid.has('country')}
            isDisabled={readOnly}
            maxLength={2}
          />
          <NativeSelect
            label={t('form.timeZone')}
            value={values.timeZone}
            onChange={(event) => set('timeZone', event.target.value)}
            options={timeZones}
            disabled={readOnly}
          />
          <NativeSelect
            label={t('form.currency')}
            value={values.defaultCurrency}
            onChange={(event) =>
              set('defaultCurrency', event.target.value as OrganizationFormValues['defaultCurrency'])
            }
            options={['TRY', 'EUR', 'USD'].map((value) => ({ label: value, value }))}
            disabled={readOnly}
          />
          <NativeSelect
            label={t('form.locale')}
            value={values.defaultLocale}
            onChange={(event) => set('defaultLocale', event.target.value as OrganizationFormValues['defaultLocale'])}
            options={[
              { label: 'Türkçe', value: 'tr' },
              { label: 'English', value: 'en' },
            ]}
            disabled={readOnly}
          />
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
