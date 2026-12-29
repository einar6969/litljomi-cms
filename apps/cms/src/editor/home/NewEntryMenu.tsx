'use client';

import { newEntryHref } from '@/editor/new-entry';
import type { NewEntryType } from '@/editor/structure';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { Menu, MenuGoto } from '@/ui/Menu';

/**
 * The start page's „Ný færsla“: one ink button, and a menu that says what each choice makes („Nýtt
 * verk“), the module's words, beside its icon (`homeEntryTypes`). Each opens the form of a new entry, as each
 * list's own button does. The menu is Radix's, kept inside the window on a phone.
 */
export function NewEntryMenu({ tenantSlug, types }: { tenantSlug: string; types: readonly NewEntryType[] }) {
  return (
    <div className="home-new">
      <Menu
        label={t.entries.new}
        className="menu-new"
        triggerClassName="btn btn-ink home-new-btn"
        trigger={
          <>
            <Icon name="plus" />
            {t.entries.new}
            <Icon name="chevronDown" />
          </>
        }
      >
        {types.map(({ type, create: label, icon }) => (
          <MenuGoto key={type} href={newEntryHref(tenantSlug, type)}>
            <span className="icon-tile">
              <Icon name={icon} />
            </span>
            {label}
          </MenuGoto>
        ))}
      </Menu>
    </div>
  );
}
