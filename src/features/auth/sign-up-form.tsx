'use client';

import { Mail01 } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/shared/password-policy';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { authClient, toFailure, withRetryAfter } from './auth-client';
import { AuthHeading, FormAlert } from './auth-card';
import { useAuthForm } from './use-auth-form';

/** Sign-up; always ends on "check your email" (the API does not reveal whether the address is registered). */
export function SignUpForm() {
  const t = useTranslations('auth');
  const form = useAuthForm();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim();
    void form.run(async () => {
      const call = withRetryAfter();
      const { error } = await authClient.signUp.email(
        {
          name: String(data.get('name')).trim(),
          email,
          password: String(data.get('password')),
          callbackURL: '/verify-email',
        },
        call.fetchOptions,
      );
      if (error) return form.fail(toFailure(error, call.failure.retryAfter));
      setSentTo(email);
    });
  };

  const resend = () =>
    void form.run(async () => {
      if (!sentTo) return;
      const call = withRetryAfter();
      const { error } = await authClient.sendVerificationEmail(
        { email: sentTo, callbackURL: '/verify-email' },
        call.fetchOptions,
      );
      if (error) return form.fail(toFailure(error, call.failure.retryAfter));
      setResent(true);
    });

  if (sentTo) {
    return (
      <div className="flex flex-col gap-8">
        <AuthHeading icon={Mail01} title={t('checkEmail.title')}>
          {t('checkEmail.body', { email: sentTo })}
        </AuthHeading>
        {form.errorText && <FormAlert>{form.errorText}</FormAlert>}
        {resent && <FormAlert tone="info">{t('checkEmail.resent')}</FormAlert>}
        <div className="flex flex-col items-center gap-4">
          <Button
            color="secondary"
            size="lg"
            className="w-full"
            onPress={resend}
            isLoading={form.pending}
            showTextWhileLoading
          >
            {t('checkEmail.resend')}
          </Button>
          <Button color="link-gray" size="md" href="/sign-in">
            {t('checkEmail.back')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <AuthHeading title={t('signUp.title')}>{t('signUp.subtitle')}</AuthHeading>
      <form onSubmit={submit} className="flex flex-col gap-6">
        {form.errorText && <FormAlert>{form.errorText}</FormAlert>}
        <div className="flex flex-col gap-5">
          <Input
            label={t('signUp.name')}
            name="name"
            autoComplete="name"
            placeholder={t('signUp.namePlaceholder')}
            isRequired
            hideRequiredIndicator
            maxLength={200}
          />
          <Input
            label={t('email')}
            name="email"
            type="email"
            autoComplete="email"
            placeholder={t('emailPlaceholder')}
            isRequired
            hideRequiredIndicator
          />
          <Input
            label={t('password')}
            name="password"
            type="password"
            autoComplete="new-password"
            placeholder={t('passwordPlaceholder')}
            hint={t('passwordHint', { min: PASSWORD_MIN_LENGTH })}
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            isRequired
            hideRequiredIndicator
          />
        </div>
        <Button type="submit" size="lg" isLoading={form.pending} showTextWhileLoading>
          {t('signUp.submit')}
        </Button>
      </form>
      <p className="flex justify-center gap-1 text-center text-sm text-tertiary">
        {t('signUp.haveAccount')}
        <Button color="link-color" size="md" href="/sign-in">
          {t('signUp.signInLink')}
        </Button>
      </p>
    </div>
  );
}
