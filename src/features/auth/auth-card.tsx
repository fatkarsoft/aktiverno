import type { FC, ReactNode } from 'react';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

/** Heading block of an auth screen: optional featured icon, title, supporting text. */
export function AuthHeading({
  icon,
  color = 'gray',
  title,
  children,
}: {
  icon?: FC<{ className?: string }>;
  color?: 'gray' | 'brand' | 'success' | 'error';
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      {icon && <FeaturedIcon icon={icon} color={color} theme={color === 'gray' ? 'modern' : 'light'} size="xl" />}
      <div className="flex flex-col gap-3">
        <h1 className="text-display-xs font-semibold text-primary md:text-display-sm">{title}</h1>
        {children && <p className="text-md text-tertiary">{children}</p>}
      </div>
    </div>
  );
}

/** Inline form alert (error or info). */
export function FormAlert({ tone = 'error', children }: { tone?: 'error' | 'info'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={
        tone === 'error'
          ? 'rounded-lg border border-error_subtle bg-error-primary px-3.5 py-3 text-sm text-error-primary'
          : 'rounded-lg border border-secondary bg-secondary px-3.5 py-3 text-sm text-secondary'
      }
    >
      {children}
    </div>
  );
}
