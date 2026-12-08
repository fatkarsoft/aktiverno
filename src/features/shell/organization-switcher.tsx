'use client';

import { Check, ChevronSelectorVertical, Plus } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { apiRequest } from '@/features/organizations/api-client';
import { Dropdown } from '@/ui/components/base/dropdown/dropdown';

export type SwitcherOrganization = { organizationId: string; name: string };

/** Shows the active organization and switches the session's active organization (server-validated membership). */
export function OrganizationSwitcher({
  organizations,
  activeId,
}: {
  organizations: SwitcherOrganization[];
  activeId: string;
}) {
  const t = useTranslations('org');
  const router = useRouter();
  const active = organizations.find((o) => o.organizationId === activeId);

  const [switching, setSwitching] = useState(false);

  // One switch at a time: overlapping requests could finish out of order and leave a different organization active.
  const choose = async (key: string) => {
    if (key === 'new') return router.push('/onboarding');
    if (key === activeId || switching) return;
    setSwitching(true);
    try {
      const result = await apiRequest('/api/v1/me/active-organization', {
        method: 'POST',
        body: { organizationId: key },
      });
      if (!result.ok) router.replace('/');
      router.refresh();
    } finally {
      setSwitching(false);
    }
  };

  return (
    <Dropdown.Root>
      <AriaButton
        aria-label={t('switcher')}
        isDisabled={switching}
        className="flex max-w-56 cursor-pointer items-center gap-2 rounded-lg border border-secondary px-3 py-2 text-sm font-semibold text-secondary outline-focus-ring transition hover:bg-primary_hover focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <span className="truncate">{active?.name}</span>
        <ChevronSelectorVertical className="size-4 shrink-0 text-fg-quaternary" aria-hidden="true" />
      </AriaButton>
      <Dropdown.Popover className="w-64">
        <Dropdown.Menu onAction={(key) => void choose(String(key))}>
          <Dropdown.Section>
            {organizations.map((organization) => (
              <Dropdown.Item
                key={organization.organizationId}
                id={organization.organizationId}
                label={organization.name}
                icon={organization.organizationId === activeId ? Check : undefined}
              />
            ))}
          </Dropdown.Section>
          <Dropdown.Separator />
          <Dropdown.Item id="new" icon={Plus} label={t('create')} />
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown.Root>
  );
}
