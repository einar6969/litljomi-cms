'use client';

import { useCreateEntry } from '@/editor/use-create-entry';
import type { NewEntryType } from '@/editor/structure';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { Menu, MenuItem } from '@/ui/Menu';
import { Notice } from '@/ui/Notice';

/**
 * The start page's „Ný færsla“: one ink button, and a menu that says what each choice makes („Nýtt
 * verk“), the module's words, beside its icon (`homeEntryTypes`). It makes an empty entry and opens it, as each
 * list's own button does. The menu is Radix's, kept inside the window on a phone.
 */
export function NewEntryMenu({ tenantSlug, types }: { tenantSlug: string; types: readonly NewEntryType[] }) {
  const { state, create } = useCreateEntry(tenantSlug);
  return (
    <div className="home-new">
      <Menu
        label={t.entries.new}
        className="menu-new"
        triggerClassName="btn btn-ink home-new-btn"
        trigger={
          <>
            {state === 'creating' ? <span className="spin" /> : <Icon name="plus" />}
            {state === 'creating' ? t.entries.creating : t.entries.new}
            <Icon name="chevronDown" />
          </>
        }
      >
        {types.map(({ type, create: label, icon }) => (
          <MenuItem key={type} onSelect={() => void create(type)} disabled={state === 'creating'}>
            <span className="icon-tile">
              <Icon name={icon} />
            </span>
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
