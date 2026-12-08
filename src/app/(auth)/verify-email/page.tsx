import { AlertCircle, CheckCircle } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthHeading } from '@/features/auth/auth-card';
import { Button } from '@/ui/components/base/buttons/button';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth.verify'))('doneTitle') };
}

/** Landing page of the verification link (Better Auth redirects here, with `?error=` when the token is invalid). */
export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const t = await getTranslations('auth.verify');
  const { error } = await searchParams;
  if (error !== undefined) {
    return (
      <div className="flex flex-col gap-8">
        <AuthHeading icon={AlertCircle} color="error" title={t('invalidTitle')}>
          {t('invalidBody')}
        </AuthHeading>
        <Button size="lg" href="/sign-in">
          {t('back')}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      <AuthHeading icon={CheckCircle} color="success" title={t('doneTitle')}>
        {t('doneBody')}
      </AuthHeading>
      <Button size="lg" href="/">
        {t('continue')}
      </Button>
    </div>
  );
}
