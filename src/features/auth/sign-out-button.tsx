'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/ui/components/base/buttons/button';
import { authClient } from './auth-client';

export function SignOutButton() {
  const t = useTranslations('common');
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const signOut = async () => {
    setPending(true);
    try {
      await authClient.signOut();
    } finally {
      router.replace('/sign-in');
      router.refresh();
    }
  };
  return (
    <Button size="lg" color="secondary" isLoading={pending} onPress={() => void signOut()}>
      {t('signOut')}
    </Button>
  );
}
