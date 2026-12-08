import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ResetPasswordForm } from '@/features/auth/reset-password-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth.reset'))('title') };
}

type Params = { token?: string | string[]; error?: string | string[] };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { token, error } = await searchParams;
  return <ResetPasswordForm token={typeof token === 'string' ? token : undefined} linkError={error !== undefined} />;
}
