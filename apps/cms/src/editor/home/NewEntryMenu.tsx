'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createEntryAction } from '@/app/(editor)/t/[tenant]/actions';
import { entryHref } from '@/editor/entry-url';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { Menu, MenuItem } from '@/ui/Menu';
import { Notice } from '@/ui/Notice';

/**
 * The start page's „Ný færsla“: one ink button, a menu of the module's list types (in its own words)
 * that creates an empty entry of the chosen type and opens it, as each list's own button does. The
 * menu is Radix's, kept inside the window on a phone.
 */
export function NewEntryMenu({ tenantSlug, types }: { tenantSlug: string; types: readonly { type: string; label: string }[] }) {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'creating' | 'failed'>('idle');
  const create = async (type: string) => {
    setState('creating');
    try {
      const { entryId } = await createEntryAction(tenantSlug, type);
      router.push(entryHref(tenantSlug, type, { id: entryId }));
    } catch {
      setState('failed');
    }
  };
  return (
    <div className="home-new">
      <Menu
        label={t.entries.new}
        triggerClassName="btn btn-ink home-new-btn"
        trigger={
          <>
            {state === 'creating' ? <span className="spin" /> : <Icon name="plus" />}
            {state === 'creating' ? t.entries.creating : t.entries.new}
            <Icon name="chevronDown" />
          </>
        }
      >
        {types.map(({ type, label }) => (
          <MenuItem key={type} onSelect={() => void create(type)} disabled={state === 'creating'}>
            {label}
          </MenuItem>
        ))}
      </Menu>
      {state === 'failed' ? (
        <Notice tone="error" role="alert">
          {t.entries.createFailed}
        </Notice>
      ) : null}
    </div>
  );
}
