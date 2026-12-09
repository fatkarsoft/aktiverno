'use client';

import { SearchLg } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/ui/components/base/buttons/button';
import { Input } from '@/ui/components/base/input/input';
import { NativeSelect } from '@/ui/components/base/select/select-native';

export type AdminFilterField =
  | { type: 'select'; key: string; label: string; options: { value: string; label: string }[] }
  | { type: 'text'; key: string; label: string; placeholder?: string; maxLength?: number; search?: boolean }
  | { type: 'date'; key: string; label: string };

/**
 * URL-driven filter bar of the platform admin lists (SPR-011): selects and dates apply at once, text fields on
 * "Uygula". A new filter starts at the first page. The page re-renders server-side from the URL.
 */
export function AdminFilters({ fields, alsoClear = [] }: { fields: AdminFilterField[]; alsoClear?: string[] }) {
  const t = useTranslations('filters');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const textKeys = fields.filter((f) => f.type === 'text').map((f) => f.key);
  const urlText = Object.fromEntries(textKeys.map((k) => [k, params.get(k) ?? '']));
  const [text, setText] = useState(urlText);
  const [synced, setSynced] = useState(JSON.stringify(urlText));
  // Text inputs follow the URL, also on back/forward.
  if (JSON.stringify(urlText) !== synced) {
    setSynced(JSON.stringify(urlText));
    setText(urlText);
  }

  const go = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    next.delete('cursor');
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const s = next.toString();
    router.push(s ? `${pathname}?${s}` : pathname);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    go(Object.fromEntries(textKeys.map((k) => [k, (text[k] ?? '').trim()])));
  };
  const active = [...fields.map((f) => f.key), ...alsoClear].some((k) => params.get(k));

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      {fields.map((field) =>
        field.type === 'select' ? (
          <NativeSelect
            key={field.key}
            className="w-full sm:w-56"
            size="sm"
            label={field.label}
            value={params.get(field.key) ?? ''}
            onChange={(e) => go({ [field.key]: e.target.value })}
            options={field.options}
          />
        ) : field.type === 'date' ? (
          <Input
            key={field.key}
            className="w-full sm:w-44"
            size="sm"
            type="date"
            label={field.label}
            value={params.get(field.key) ?? ''}
            onChange={(value) => go({ [field.key]: value })}
          />
        ) : (
          <Input
            key={field.key}
            className="w-full sm:w-64"
            size="sm"
            label={field.label}
            placeholder={field.placeholder}
            icon={field.search ? SearchLg : undefined}
            value={text[field.key] ?? ''}
            onChange={(value) => setText((prev) => ({ ...prev, [field.key]: value }))}
            maxLength={field.maxLength ?? 100}
          />
        ),
      )}
      {textKeys.length > 0 && (
        <Button type="submit" size="sm" color="secondary">
          {t('apply')}
        </Button>
      )}
      {active && (
        <Button
          size="sm"
          color="link-gray"
          onPress={() => {
            setText(Object.fromEntries(textKeys.map((k) => [k, ''])));
            go(Object.fromEntries([...fields.map((f) => f.key), ...alsoClear].map((k) => [k, ''])));
          }}
        >
          {t('clear')}
        </Button>
      )}
    </form>
  );
}
