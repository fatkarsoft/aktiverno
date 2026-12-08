'use client';

import { ThemeProvider } from 'next-themes';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { RouterProvider } from 'react-aria-components';

declare module 'react-aria-components' {
  interface RouterConfig {
    routerOptions: NonNullable<Parameters<ReturnType<typeof useRouter>['push']>[1]>;
  }
}

/** Client providers: light/dark theme (Untitled UI's `.dark-mode` class) and client-side navigation for React Aria links. */
export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <RouterProvider navigate={router.push}>
      <ThemeProvider
        attribute="class"
        value={{ light: 'light-mode', dark: 'dark-mode' }}
        enableSystem
        disableTransitionOnChange
      >
        {children}
      </ThemeProvider>
    </RouterProvider>
  );
}
