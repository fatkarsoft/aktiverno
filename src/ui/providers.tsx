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

/**
 * next-themes' anti-flash script must run when the server renders the page. When React renders it again on the client
 * (client navigation into a fresh tree) it is inert anyway, and React 19 warns about script tags; marking that client
 * copy as a data block avoids the warning. The attribute differs only between server and client copies, hence
 * `suppressHydrationWarning`.
 */
const themeScriptProps = {
  type: typeof window === 'undefined' ? 'text/javascript' : 'application/json',
  suppressHydrationWarning: true,
} as const;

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
          scriptProps={themeScriptProps}
        >
          {children}
        </ThemeProvider>
      </UiTextProvider>
    </RouterProvider>
  );
}
