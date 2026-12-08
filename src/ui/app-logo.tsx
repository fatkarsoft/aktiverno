import { cx } from '@/ui/utils/cx';

/** Aktiverno mark + wordmark (placeholder brand until the final logo exists). */
export function AppLogo({ className, showWordmark = true }: { className?: string; showWordmark?: boolean }) {
  return (
    <span className={cx('inline-flex items-center gap-2', className)}>
      <svg viewBox="0 0 32 32" aria-hidden="true" className="size-8 shrink-0">
        <rect width="32" height="32" rx="8" className="fill-fg-brand-primary" />
        <path
          d="M9 23 16 9l7 14M12 18h8"
          fill="none"
          stroke="white"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {showWordmark && <span className="text-lg font-semibold text-primary">Aktiverno</span>}
    </span>
  );
}
