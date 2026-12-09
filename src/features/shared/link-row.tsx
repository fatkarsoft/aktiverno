'use client';

import { useRouter } from 'next/navigation';
import type { MouseEvent, ReactNode } from 'react';
import { cx } from '@/ui/utils/cx';

/** Clicks on these keep their own behaviour (a link, button or field inside the row). */
const INTERACTIVE = 'a, button, input, select, textarea, label, [role="button"], [role="link"]';

/**
 * A list row that opens its detail page when clicked anywhere (owner request 2026-12-10). The row still holds a normal
 * link to the same page, so keyboard users and screen readers reach it as before; Ctrl/⌘-click opens a new tab.
 */
export function LinkRow({
  href,
  as = 'tr',
  className,
  children,
}: {
  href: string;
  as?: 'tr' | 'li';
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const onClick = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as Element).closest(INTERACTIVE)) return;
    // Selecting text in a row is not a click on it.
    if (window.getSelection()?.toString()) return;
    if (event.metaKey || event.ctrlKey) window.open(href, '_blank', 'noopener');
    else router.push(href);
  };
  const Tag = as;
  return (
    <Tag
      onClick={onClick}
      onMouseEnter={() => router.prefetch(href)}
      className={cx('cursor-pointer hover:bg-primary_hover', className)}
    >
      {children}
    </Tag>
  );
}
