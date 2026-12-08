import type { ReactNode } from 'react';
import { AppLogo } from '@/ui/app-logo';
import { LanguageSwitcher } from '@/ui/language-switcher';
import { ThemeToggle } from '@/ui/theme-toggle';

export default function OnboardingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-4 py-4 md:px-8">
        <AppLogo />
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 justify-center px-4 pt-6 pb-12 md:pt-10">
        <div className="w-full max-w-xl">{children}</div>
      </main>
    </div>
  );
}
