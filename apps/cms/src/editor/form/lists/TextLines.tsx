'use client';

import { draftLimit } from '@litljomi/cms-schema/src/fields/text.ts';
import { useRef } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { OneLine } from '@/ui/OneLine';
import { LostText, useLostPaste } from '@/ui/LostText';
import type { FieldProps } from '../field-registry';
import { isNearLimit, overLimit } from '../guide';
import { useRefusedItems } from '../refused-items';
import { Grip, useDragOrder, useSettle } from '@/editor/drag-order';
import { ListFrame, useFocusItem } from './ListFrame';
import { fill, useListItems } from './list-items';

/**
 * A list of one-line texts as lines (`view: 'lines'`), typed in place; a long one wraps. Enter adds the next line, and
 * Backspace in an empty one takes it away. A line moves by its handle, by dragging or with the arrow
 * keys, or with Alt and an arrow while typing. `firstLabel` says what the first line is on the site, and
 * stands by whichever line is first. A line's limit binds publishing, as a text field's does (WR-03):
 * its length shows in the last fifth before the limit, and a line over it is named in a notice under
 * the list, with how much is over.
 */
export function TextLines({ id, label, required, value, onChange, of, min, max, firstLabel, help, notices = [], empty }: FieldProps) {
  const list = useListItems<string>({ value, onChange, max, label: of?.label ?? label });
  const root = useRef<HTMLOListElement>(null);
  const drag = useDragOrder({ root, axis: 'list', onMove: list.move });
  useSettle(root, list.items.map((item) => item._key).join());
  const focusItem = useFocusItem(root);
  const refused = useRefusedItems();
  const addButton = useRef<HTMLButtonElement>(null);
  const limit = of?.max;
  const paste = useLostPaste(limit === undefined ? undefined : draftLimit(limit));
  // Each line over its limit, by name: „Slagorð 2: 12 stöfum of langt …“.
  const over = list.items.flatMap((item, index) => {
    const notice = typeof item.value === 'string' ? overLimit(item.value.length, limit) : null;
    return notice ? [{ ...notice, code: `tooLong:${item._key}`, text: `${list.nameOf(index)}: ${notice.text}` }] : [];
  });
  const add = (at?: number) => {
    const [key] = list.add([null], at);
    if (key !== undefined) focusItem(key, '.line-text');
  };
  const remove = (index: number) => {
    const neighbour = list.items[index - 1] ?? list.items[index + 1];
    list.remove(index);
    if (neighbour) focusItem(neighbour._key, '.line-text');
    else addButton.current?.focus();
  };
  return (
    <ListFrame
      id={id}
      label={label}
      required={required}
      min={min}
      max={max}
      help={help}
      notices={[...notices, ...over]}
      list={list}
      focusItem={(key) => focusItem(key, '.line-text')}
      actions={
        <Button ref={addButton} size="sm" disabled={list.full} onClick={() => add()}>
          <Icon name="plus" />
          {t.editor.list.add}
        </Button>
      }
    >
      {list.items.length === 0 ? <p className="help">{empty ?? t.editor.list.empty}</p> : null}
      <ol ref={root} className="lines">
        {list.items.map((item, index) => {
          const name = list.nameOf(index);
          const text = typeof item.value === 'string' ? item.value : '';
          const first = index === 0 && firstLabel !== undefined;
          return (
            <li key={item._key} data-item-key={item._key} data-first={first ? '' : undefined} data-dragging={drag.dragging === item._key ? '' : undefined} data-refused={refused.has(item._key) ? '' : undefined}>
              <span className="line-n num" aria-hidden="true">
                {index + 1}
              </span>
              <Grip name={name} index={index} drag={drag} move={list.move} />
              <OneLine
                className="line-text"
                data-drag-picture=""
                aria-label={first ? `${name}, ${firstLabel}` : name}
                maxLength={limit === undefined ? undefined : draftLimit(limit)}
                value={text}
                onPaste={paste.taking((next) => list.replace(item._key, next === '' ? null : next))}
                onChange={(next) => list.replace(item._key, next === '' ? null : next)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (!list.full) add(index + 1);
                  } else if (e.key === 'Backspace' && text === '') {
                    e.preventDefault();
                    remove(index);
                  } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                    e.preventDefault();
                    list.move(index, index + (e.key === 'ArrowUp' ? -1 : 1));
                    focusItem(item._key, '.line-text');
                  }
                }}
              />
              {limit !== undefined && (text.length > limit || isNearLimit(text.length, limit)) ? (
                <span className="line-left num" aria-hidden="true" data-over={text.length > limit ? '' : undefined}>
                  {text.length}/{limit}
                </span>
              ) : null}
              {first ? (
                <span className="line-first" aria-hidden="true">
                  {firstLabel}
                </span>
              ) : null}
              <button type="button" className="icbtn line-x" aria-label={fill(t.editor.list.remove, { item: name })} onClick={() => remove(index)}>
                <Icon name="close" />
              </button>
            </li>
          );
        })}
      </ol>
      {drag.layer}
      <LostText text={paste.lost} onDismiss={paste.forget} testId={`${id}-lost`} />
    </ListFrame>
  );
}
