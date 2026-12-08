import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ResetPasswordForm } from '@/features/auth/reset-password-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth.setup'))('title') };
}

type Params = { token?: string | string[] };

/** Set-password link of an account created by the platform admin or an organization owner (ADR-0012). */
export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { token } = await searchParams;
  return <ResetPasswordForm mode="setup" token={typeof token === 'string' ? token : undefined} linkError={false} />;
}
