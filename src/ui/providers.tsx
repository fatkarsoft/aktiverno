'use client';

import { useTranslations } from 'next-intl';
import { ThemeProvider } from 'next-themes';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { RouterProvider } from 'react-aria-components';
import { UiTextProvider } from './ui-text';

declare module 'react-aria-components' {
  interface RouterConfig {
    routerOptions: NonNullable<Parameters<ReturnType<typeof useRouter>['push']>[1]>;
  }
}

/** Client providers: translated UI texts for copied components, light/dark theme (Untitled UI's `.dark-mode` class) and client-side navigation for React Aria links. */
export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  const t = useTranslations('common');
  return (
    <RouterProvider navigate={router.push}>
      <UiTextProvider value={{ togglePasswordVisibility: t('togglePassword') }}>
        <ThemeProvider
          attribute="class"
          value={{ light: 'light-mode', dark: 'dark-mode' }}
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </UiTextProvider>
    </RouterProvider>
  );
}
