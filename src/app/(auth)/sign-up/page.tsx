import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirectIfSignedIn } from '@/features/auth/redirect-if-signed-in';
import { SignUpForm } from '@/features/auth/sign-up-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth.signUp'))('submit') };
}

export default async function SignUpPage() {
  await redirectIfSignedIn();
  return <SignUpForm />;
}
