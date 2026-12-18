import type { ComponentProps } from 'react';
import { Icon } from './Icon';

type Props = Omit<ComponentProps<'input'>, 'type' | 'id' | 'className'> & {
  id: string;
  /** The field's name for a screen reader; its placeholder may be shorter. */
  label: string;
  /** The page has the `/` shortcut (editor/SearchShortcut). */
  shortcut?: boolean;
};

/** A toolbar's search: one field with its icon, and the key that reaches it. */
export function SearchField({ id, label, shortcut = false, ...input }: Props) {
  return (
    <div className="search list-search">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Icon name="search" />
      <input id={id} type="search" enterKeyHint="search" {...input} />
      {shortcut ? (
        <span className="kbd" aria-hidden="true">
          /
        </span>
      ) : null}
    </div>
  );
}
