'use client';

import { AlertCircle, CheckCircle, Lock01 } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/shared/password-policy';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { authClient, toFailure, withRetryAfter } from './auth-client';
import { AuthHeading, FormAlert } from './auth-card';
import { useAuthForm } from './use-auth-form';

/** Reset with the token from the email link (`/reset-password?token=…`, or `?error=INVALID_TOKEN`). */
export function ResetPasswordForm({ token, linkError }: { token: string | undefined; linkError: boolean }) {
  const t = useTranslations('auth');
  const form = useAuthForm();
  const [done, setDone] = useState(false);
  const [mismatch, setMismatch] = useState(false);

  if (done) {
    return (
      <div className="flex flex-col gap-8">
        <AuthHeading icon={CheckCircle} color="success" title={t('reset.doneTitle')}>
          {t('reset.doneBody')}
        </AuthHeading>
        <Button size="lg" href="/sign-in">
          {t('reset.continue')}
        </Button>
      </div>
    );
  }

  if (linkError || !token || form.error?.kind === 'invalidToken') {
    return (
      <div className="flex flex-col gap-8">
        <AuthHeading icon={AlertCircle} color="error" title={t('reset.invalidTitle')}>
          {t('reset.invalidBody')}
        </AuthHeading>
        <Button size="lg" href="/forgot-password">
          {t('reset.requestNew')}
        </Button>
      </div>
    );
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const newPassword = String(data.get('password'));
    if (newPassword !== String(data.get('confirm'))) return setMismatch(true);
    setMismatch(false);
    void form.run(async () => {
      const call = withRetryAfter();
      const { error } = await authClient.resetPassword({ newPassword, token }, call.fetchOptions);
      if (error) return form.fail(toFailure(error, call.failure.retryAfter));
      setDone(true);
    });
  };

  return (
    <div className="flex flex-col gap-8">
      <AuthHeading icon={Lock01} title={t('reset.title')}>
        {t('reset.subtitle')}
      </AuthHeading>
      <form onSubmit={submit} className="flex flex-col gap-6">
        {form.errorText && <FormAlert>{form.errorText}</FormAlert>}
        <div className="flex flex-col gap-5">
          <Input
            label={t('reset.newPassword')}
            name="password"
            type="password"
            autoComplete="new-password"
            placeholder={t('passwordPlaceholder')}
            hint={t('passwordHint', { min: PASSWORD_MIN_LENGTH })}
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            isRequired
            hideRequiredIndicator
            onChange={() => setMismatch(false)}
          />
          <Input
            label={t('reset.confirmPassword')}
            name="confirm"
            type="password"
            autoComplete="new-password"
            placeholder={t('passwordPlaceholder')}
            isInvalid={mismatch}
            hint={mismatch ? t('reset.mismatch') : undefined}
            // React Aria blocks native submission while a field is invalid: clear the error on edit
            onChange={() => setMismatch(false)}
            isRequired
            hideRequiredIndicator
          />
        </div>
        <Button type="submit" size="lg" isLoading={form.pending} showTextWhileLoading>
          {t('reset.submit')}
        </Button>
      </form>
    </div>
  );
}
