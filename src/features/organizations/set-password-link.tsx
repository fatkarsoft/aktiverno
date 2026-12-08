'use client';

import { Check, Copy01 } from '@untitledui/icons';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import type { SetPasswordLink } from '@/modules/organizations/contracts/views';
import { Button } from '@/ui/components/base/buttons/button';

/**
 * A freshly issued set-password link (ADR-0012), shown once to the person who created the account so they can hand it
 * over. It is not stored in the page afterwards; a lost link is replaced by issuing a new one.
 */
export function SetPasswordLinkBox({ link, name }: { link: SetPasswordLink; name: string }) {
  const t = useTranslations('org.setPassword');
  const format = useFormatter();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-brand bg-brand-primary p-4">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-semibold text-primary">{t('title', { name })}</span>
        <span className="text-sm text-tertiary">
          {t('hint', { date: format.dateTime(new Date(link.expiresAt), { dateStyle: 'medium', timeStyle: 'short' }) })}
        </span>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          readOnly
          value={link.url}
          aria-label={t('label')}
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0 flex-1 rounded-lg bg-primary px-3 py-2 font-mono text-xs text-secondary ring-1 ring-primary ring-inset"
        />
        <Button size="sm" color="secondary" iconLeading={copied ? Check : Copy01} onPress={() => void copy()}>
          {copied ? t('copied') : t('copy')}
        </Button>
      </div>
    </div>
  );
}
