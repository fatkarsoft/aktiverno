import type { ReactNode } from 'react';
import { AppLogo } from '@/ui/app-logo';
import { LanguageSwitcher } from '@/ui/language-switcher';
import { ThemeToggle } from '@/ui/theme-toggle';

/** Public account screens: a single centered column (Untitled UI "simple" auth layout). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-4 py-4 md:px-8">
        <AppLogo />
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 justify-center px-4 pt-8 pb-12 md:pt-16">
        <div className="w-full max-w-90">{children}</div>
      </main>
    </div>
  );
}
