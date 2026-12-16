'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { describedByOf, fieldErrorId, fieldHelpId } from '@/ui/Field';
import type { FieldProps } from '../field-registry';
import { fill, listHelp, type ListItems } from './list-items';

/**
 * What a list's name is on the page: a heading of the form, one under its section's heading, or, for
 * a list inside a group or another list's item, a label like its neighbours'.
 */
export const ListHeading = createContext<'h2' | 'h3' | 'span'>('h2');

type Props = Pick<FieldProps, 'id' | 'label' | 'required' | 'min' | 'max'> & {
  list: Pick<ListItems<unknown>, 'items' | 'invalid' | 'removed' | 'announcement'>;
  /** Puts the focus on an item an undone removal has brought back. */
  focusItem: (key: string) => void;
  /** Beside the count: what the items lack. */
  aside?: ReactNode;
  /** At the end of the heading's line. */
  actions?: ReactNode;
  children: ReactNode;
};

/**
 * The frame of every list: its name (`ListHeading`) with how many of how many, the last
 * removal with its way back, the items, and the live region that says each change. The count stands in
 * for the list's rule, which stays the group's description for a screen reader.
 */
export function ListFrame({ id, label, required, min, max, list, focusItem, aside, actions, children }: Props) {
  const Name = useContext(ListHeading);
  const { removed } = list;
  const help = listHelp({ min, max });
  const error = list.invalid ? t.editor.invalidStored : null;
  const count = { n: list.items.length, max: max ?? 0 };
  return (
    <div id={id} role="group" aria-labelledby={`${id}-label`} aria-describedby={describedByOf(id, { help, error })} className="lv">
      <div className="lv-head">
        <Name id={`${id}-label`} className="lv-title">
          {label}
          {required ? (
            <span aria-hidden="true" data-required-marker="" className="req">
              *
            </span>
          ) : null}
        </Name>
        {max !== undefined ? (
          <span className="lv-count num" aria-hidden="true">
            {fill(t.editor.list.count, count)}
          </span>
        ) : null}
        {aside}
        {removed ? (
          <span className="lv-removed">
            {removed.line}{' '}
            <button
              type="button"
              className="lnk"
              onClick={() => {
                removed.undo();
                focusItem(removed.key);
              }}
            >
              {t.editor.list.undo}
            </button>
          </span>
        ) : null}
        {actions ? <span className="lv-acts">{actions}</span> : null}
      </div>
      {help ? (
        <span id={fieldHelpId(id)} className="sr-only">
          {help}
        </span>
      ) : null}
      {children}
      {error ? (
        <span id={fieldErrorId(id)} role="alert" className="err">
          {error}
        </span>
      ) : null}
      {/* Not role="status": the form's save status is the page's one status region. */}
      <p aria-live="polite" data-testid="list-announcement" className="sr-only">
        {list.announcement}
      </p>
    </div>
  );
}

/** Focuses a part of an item once the change that made or moved it has been rendered. */
export function useFocusItem(root: RefObject<HTMLElement | null>) {
  const [next, setNext] = useState<{ key: string | null; part: string } | null>(null);
  useEffect(() => {
    if (next === null) return;
    setNext(null);
    const within = next.key === null ? root.current : root.current?.querySelector(`:scope > [data-item-key="${CSS.escape(next.key)}"]`);
    within?.querySelector<HTMLElement>(next.part)?.focus();
  }, [next, root]);
  return useCallback((key: string | null, part: string) => setNext({ key, part }), []);
}
