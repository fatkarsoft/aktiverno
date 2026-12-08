'use client';

import { ArrowLeft, Key01, Mail01 } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { authClient, toFailure, withRetryAfter } from './auth-client';
import { AuthHeading, FormAlert } from './auth-card';
import { useAuthForm } from './use-auth-form';

export function ForgotPasswordForm() {
  const t = useTranslations('auth');
  const form = useAuthForm();
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email')).trim();
    void form.run(async () => {
      const call = withRetryAfter();
      const { error } = await authClient.requestPasswordReset(
        { email, redirectTo: '/reset-password' },
        call.fetchOptions,
      );
      if (error) return form.fail(toFailure(error, call.failure.retryAfter));
      setSentTo(email);
    });
  };

  const back = (
    <div className="flex justify-center">
      <Button color="link-gray" size="md" href="/sign-in" iconLeading={ArrowLeft}>
        {t('forgot.back')}
      </Button>
    </div>
  );

  if (sentTo) {
    return (
      <div className="flex flex-col gap-8">
        <AuthHeading icon={Mail01} title={t('forgot.sentTitle')}>
          {t('forgot.sentBody', { email: sentTo })}
        </AuthHeading>
        {back}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <AuthHeading icon={Key01} title={t('forgot.title')}>
        {t('forgot.subtitle')}
      </AuthHeading>
      <form onSubmit={submit} className="flex flex-col gap-6">
        {form.errorText && <FormAlert>{form.errorText}</FormAlert>}
        <Input
          label={t('email')}
          name="email"
          type="email"
          autoComplete="email"
          placeholder={t('emailPlaceholder')}
          isRequired
          hideRequiredIndicator
        />
        <Button type="submit" size="lg" isLoading={form.pending} showTextWhileLoading>
          {t('forgot.submit')}
        </Button>
      </form>
      {back}
    </div>
  );
}
