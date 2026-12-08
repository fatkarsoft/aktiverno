'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { authClient, toFailure, withRetryAfter } from './auth-client';
import { AuthHeading, FormAlert } from './auth-card';
import { safeNextPath } from './auth-errors';
import { useAuthForm } from './use-auth-form';

export function SignInForm({ next }: { next: string | undefined }) {
  const t = useTranslations('auth');
  const router = useRouter();
  const form = useAuthForm();
  const [email, setEmail] = useState('');
  const [resent, setResent] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setResent(false);
    void form.run(async () => {
      const call = withRetryAfter();
      const { error } = await authClient.signIn.email(
        { email: String(data.get('email')), password: String(data.get('password')) },
        call.fetchOptions,
      );
      if (error) return form.fail(toFailure(error, call.failure.retryAfter));
      router.replace(safeNextPath(next));
      router.refresh();
    });
  };

  const resend = () =>
    void form.run(async () => {
      const call = withRetryAfter();
      const { error } = await authClient.sendVerificationEmail(
        { email, callbackURL: '/verify-email' },
        call.fetchOptions,
      );
      if (error) return form.fail(toFailure(error, call.failure.retryAfter));
      setResent(true);
    });

  return (
    <div className="flex flex-col gap-8">
      <AuthHeading title={t('signIn.title')}>{t('signIn.subtitle')}</AuthHeading>
      <form onSubmit={submit} className="flex flex-col gap-6">
        {form.errorText && <FormAlert>{form.errorText}</FormAlert>}
        {form.error?.kind === 'notVerified' && (
          <FormAlert tone="info">
            <span className="flex flex-col items-start gap-2">
              {t('notVerified.message')}
              <Button type="button" color="link-color" size="sm" onPress={resend} isDisabled={form.pending}>
                {t('notVerified.resend')}
              </Button>
            </span>
          </FormAlert>
        )}
        {resent && <FormAlert tone="info">{t('checkEmail.resent')}</FormAlert>}
        <div className="flex flex-col gap-5">
          <Input
            label={t('email')}
            name="email"
            type="email"
            autoComplete="email"
            placeholder={t('emailPlaceholder')}
            isRequired
            hideRequiredIndicator
            value={email}
            onChange={setEmail}
            size="md"
          />
          <Input
            label={t('password')}
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder={t('passwordPlaceholder')}
            isRequired
            hideRequiredIndicator
            size="md"
          />
        </div>
        <div className="flex justify-end">
          <Button color="link-color" size="md" href="/forgot-password">
            {t('signIn.forgot')}
          </Button>
        </div>
        <Button type="submit" size="lg" isLoading={form.pending} showTextWhileLoading>
          {t('signIn.submit')}
        </Button>
      </form>
      <p className="flex justify-center gap-1 text-center text-sm text-tertiary">
        {t('signIn.noAccount')}
        <Button color="link-color" size="md" href="/sign-up">
          {t('signIn.signUpLink')}
        </Button>
      </p>
    </div>
  );
}
