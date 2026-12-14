'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

type MenuProps = {
  /** The trigger's accessible name and title. */
  label: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
  /** The trigger's own class (`icbtn` by default). */
  triggerClassName?: string;
};

/**
 * A menu of actions behind an icon button, in A2's look: Radix `DropdownMenu`, the one third-party
 * primitive Phase C adds (docs/plans/phase-c.md). Radix gives the menu its roles, the arrow keys,
 * typeahead, Escape and focus back to the trigger.
 */
export function Menu({ label, open, onOpenChange, children, triggerClassName = 'icbtn' }: MenuProps) {
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger className={triggerClassName} aria-label={label} title={label}>
        <Icon name="more" size={20} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu" align="end" sideOffset={6} collisionPadding={12}>
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

type ItemProps = {
  /** What the item does. Call `event.preventDefault()` to keep the menu open (an item that says what it did first). */
  onSelect: (event: Event) => void;
  /** Red: the item takes something away. */
  danger?: boolean;
  disabled?: boolean;
  children: ReactNode;
};

export function MenuItem({ onSelect, danger = false, disabled = false, children }: ItemProps) {
  return (
    <DropdownMenu.Item className={danger ? 'menu-item menu-danger' : 'menu-item'} disabled={disabled} onSelect={onSelect}>
      {children}
    </DropdownMenu.Item>
  );
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="menu-sep" />;
}
