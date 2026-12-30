'use client';

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import Link from 'next/link';
import { useRef, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

type MenuProps = {
  /** The trigger's accessible name and title. */
  label: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
  /** The trigger's own class (`icbtn` by default). */
  triggerClassName?: string;
  /** The trigger's content in place of the "more" icon (a button with words); its name is still `label`. */
  trigger?: ReactNode;
  /** The menu's own class, beside `menu`. */
  className?: string;
  /** Which side of the trigger the menu opens on (below it by default), its alignment and its distance. */
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  /** Attributes for the trigger button, such as a test id. */
  triggerProps?: Record<string, string | undefined>;
  /** What takes the focus as the menu closes, in place of its trigger: something an item has just opened in the page. Null: the trigger does. */
  returnFocus?: () => HTMLElement | null;
  /** The trigger is there and does nothing (a control that waits for the page to be ready). */
  disabled?: boolean;
  /** The trigger does nothing for now but keeps the focus (`aria-disabled`): what the menu asked for is on its way. */
  waiting?: boolean;
};

const OPENS = new Set(['Enter', ' ', 'ArrowDown']);

/**
 * A menu of actions behind an icon button, in A2's look: Radix `DropdownMenu`, the one third-party
 * primitive (docs/design-system.md, "Interaction principles"). Radix gives the menu its roles, the arrow keys,
 * typeahead, Escape and focus back to the trigger.
 */
export function Menu({ label, open, onOpenChange, children, triggerClassName = 'icbtn', trigger: content, className, side, align = 'end', sideOffset = 6, triggerProps, returnFocus, disabled, waiting = false }: MenuProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger ref={trigger} className={triggerClassName} {...triggerProps} disabled={disabled} aria-disabled={waiting || undefined}
        // Radix opens nothing on an event that was prevented.
        onPointerDown={waiting ? (event) => event.preventDefault() : undefined}
        onKeyDown={waiting ? (event) => void (OPENS.has(event.key) && event.preventDefault()) : undefined}
        aria-label={content === undefined ? label : undefined} title={content === undefined ? label : undefined}>
        {content ?? <Icon name="more" size={20} />}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={className ? `menu ${className}` : 'menu'}
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={12}
          // Focus back to the trigger as the menu closes, said outright: WebKit lost it otherwise.
          // While an item's dialog is open the trigger is inert, so the dialog keeps the focus.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (returnFocus?.() ?? trigger.current)?.focus();
          }}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

type ItemProps = {
  /** What the item does. Call `event.preventDefault()` to keep the menu open (an item that says what it did first). */
  onSelect: (event: Event) => void;
  /** What the item does, as its dialog shows it (docs/design-system.md, "Overlays"). */
  icon?: IconName;
  /** Red: the item takes something away. */
  danger?: boolean;
  disabled?: boolean;
  children: ReactNode;
};

export function MenuItem({ onSelect, icon, danger = false, disabled = false, children }: ItemProps) {
  return (
    <DropdownMenu.Item className={danger ? 'menu-item menu-danger' : 'menu-item'} disabled={disabled} onSelect={onSelect}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </DropdownMenu.Item>
  );
}

/**
 * An item that is a link to another page, opened in a new tab so that the work in hand stays where
 * it is: the anchor is the menu item itself, so the keyboard and a press both follow it.
 */
export function MenuLink({ href, icon, label, children }: { href: string; icon?: IconName; /** Its name, where that says more than its words (that it opens a new tab). */ label?: string; children: ReactNode }) {
  return (
    <DropdownMenu.Item asChild>
      <a className="menu-item menu-link" href={href} target="_blank" rel="noopener" aria-label={label}>
        {icon ? <Icon name={icon} /> : null}
        {children}
        <Icon name="arrowUpRight" />
      </a>
    </DropdownMenu.Item>
  );
}

/** An item that goes to another page of the CMS, here. A link to the browser too: it can be opened in a tab of its own. Nothing is fetched before it is chosen. */
export function MenuGoto({ href, children }: { href: string; children: ReactNode }) {
  return (
    <DropdownMenu.Item asChild>
      <Link className="menu-item" href={href} prefetch={false}>
        {children}
      </Link>
    </DropdownMenu.Item>
  );
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="menu-sep" />;
}
