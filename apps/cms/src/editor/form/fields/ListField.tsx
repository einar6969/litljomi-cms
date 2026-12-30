'use client';

import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import type { FieldProps } from '../field-registry';
import { FieldInput } from '../FieldInput';
import type { FieldDescriptor } from '../descriptors';
import { SiblingValues } from '../FieldGuide';
import { NO_SIBLINGS } from '../guide';
import { GalleryList } from '../lists/GalleryList';
import { ListFrame, ListHeading } from '../lists/ListFrame';
import { fill, useListItems } from '../lists/list-items';
import { ReferenceCards } from '../lists/ReferenceCards';
import { TextLines } from '../lists/TextLines';
import { refOf, useReferenceOptions, type LoadedReferences } from '../lists/use-reference-options';
import { useLocked } from '../locked';
import { NONE, OPEN_ITEM_EVENT, RefusedItems, useRefusedItems } from '../refused-items';

/**
 * What a closed item is known by: the first of its group's fields that is a text or a reference
 * (Phase C, Reitir). A reference is known by its entry's title, so the entries are read for it.
 */
const summaryField = (of: FieldDescriptor | undefined): FieldDescriptor | undefined => (of?.kind === 'group' ? of.fields?.find((f) => f.kind === 'text' || f.kind === 'reference') : undefined);

/** The entry a closed item is known by, where it is known by one. */
const summaryRef = (known: FieldDescriptor | undefined, value: unknown): string | null =>
  known?.kind === 'reference' && typeof value === 'object' && value !== null ? refOf((value as Record<string, unknown>)[known.key]) : null;

/**
 * A closed item's summary: that field's text, or the title of the entry it refers to; one that is gone
 * says so. While the reference is still to be chosen, the group's first text stands in. Null when there
 * is nothing to say yet, and the item's name stands alone.
 */
export function itemSummary(of: FieldDescriptor | undefined, value: unknown, loaded: LoadedReferences | null): string | null {
  const known = summaryField(of);
  if (!known || typeof value !== 'object' || value === null) return null;
  const data = value as Record<string, unknown>;
  const ref = summaryRef(known, value);
  if (ref === null) {
    const first = of?.fields?.find((f) => f.kind === 'text');
    const text = first ? data[first.key] : undefined;
    return typeof text === 'string' && text.trim() !== '' ? text.trim() : null;
  }
  if (loaded === null) return null;
  const entry = loaded.byId.get(ref);
  if (entry) return entry.title ?? t.entries.untitled;
  return loaded.isGone(ref) ? t.editor.cards.missing : null;
}

/** After a render: focus an item's handle, a new item's first control, or the add button. */
type Focus = { key: string; target: 'handle' | 'control' } | { key: null; target: 'add' };

const FOCUSABLE = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], button:not([disabled])';

/**
 * A list (spec §5.2, "reorderable"), shown by the editor made for its kind of item (`view`, from the
 * module or `defaultView` in `../descriptors`), and otherwise each item in a box of its own. All of
 * them keep the same stored value through `useListItems`, in the same frame (`../lists/`).
 */
export function ListField(props: FieldProps) {
  switch (props.view) {
    case 'gallery':
      return <GalleryList {...props} />;
    case 'cards':
      return <ReferenceCards {...props} />;
    case 'lines':
      return <TextLines {...props} />;
    default:
      return <BoxedList {...props} />;
  }
}

/**
 * Each item in a box, rendered through the registry with the item field, plus add and remove. Items
 * are reordered by dragging the handle, by the handle's arrow keys (focus stays on the moved item's
 * handle) or by the move buttons. The key travels with the item, so a nested field keeps its state,
 * help and error text when its item moves. Each item's controls derive their ids from the list's id
 * and the item's key. Items that are groups are closed to one line, their summary, until opened.
 */
function BoxedList({ id, label, required, value, onChange, of, min, max, help, notices, empty }: FieldProps) {
  const l = t.editor.list;
  const list = useListItems<unknown>({ value, onChange, max, label: of?.label ?? label });
  const { items } = list;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  // The buttons that open an item are held with the rest: a locked form shows them all.
  const locked = useLocked();
  const [focus, setFocus] = useState<Focus | null>(null);
  // Dragging starts from the handle only, so text in an item's inputs stays selectable.
  const [armed, setArmed] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const root = useRef<HTMLOListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focus === null) return;
    setFocus(null);
    if (focus.key === null) {
      addButton.current?.focus();
      return;
    }
    const item = root.current?.querySelector<HTMLElement>(`:scope > [data-item-key="${focus.key}"]`);
    const handle = item?.querySelector<HTMLElement>(':scope > div > [data-handle]');
    // A new item's control may not take focus yet (a reference picker is disabled while its
    // options load): its handle takes it instead.
    const control = focus.target === 'control' ? item?.querySelector<HTMLElement>(':scope > [data-item-body]')?.querySelector<HTMLElement>(FOCUSABLE) : null;
    (control ?? handle)?.focus();
  }, [focus]);

  const move = (from: number, to: number) => {
    const key = items[from]?._key;
    if (key === undefined || from === to || to < 0 || to >= items.length) return;
    list.move(from, to);
    setFocus({ key, target: 'handle' });
  };

  const add = () => {
    const [key] = list.add([null]);
    if (key === undefined) return;
    setOpen((was) => new Set(was).add(key));
    setFocus({ key, target: 'control' });
  };

  const remove = (index: number) => {
    const neighbour = items[index + 1] ?? items[index - 1];
    list.remove(index);
    setFocus(neighbour ? { key: neighbour._key, target: 'handle' } : { key: null, target: 'add' });
  };

  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    move(index, e.key === 'ArrowUp' ? index - 1 : index + 1);
  };

  const onDrop = (e: DragEvent<HTMLLIElement>, index: number) => {
    e.preventDefault();
    const from = items.findIndex((item) => item._key === dragged);
    setDragged(null);
    setArmed(null);
    if (from !== -1) move(from, index);
  };

  // R16: the items a refused publish names get the error look.
  const refusedItems = useRefusedItems();
  // Local state only. A new item, and one a refusal's link names, opens.
  const collapsible = of?.kind === 'group';
  const known = summaryField(of);
  const { loaded } = useReferenceOptions(known?.to ?? [], items.map((item) => summaryRef(known, item.value)));
  useEffect(() => {
    const ol = root.current;
    if (!ol || !collapsible) return;
    const onOpen = (event: Event) => {
      const key = (event.target as HTMLElement | null)?.dataset.itemKey;
      // Open before the link moves the focus into the item.
      if (key) flushSync(() => setOpen((was) => new Set(was).add(key)));
    };
    ol.addEventListener(OPEN_ITEM_EVENT, onOpen);
    return () => ol.removeEventListener(OPEN_ITEM_EVENT, onOpen);
  }, [collapsible]);
  const allOpen = items.length > 0 && items.every((item) => open.has(item._key));

  return (
    <ListFrame
      id={id}
      label={label}
      required={required}
      min={min}
      max={max}
      help={help}
      notices={notices}
      list={list}
      focusItem={(key) => setFocus({ key, target: 'handle' })}
      actions={
        collapsible && items.length > 0 ? (
          <Button variant="quiet" size="sm" aria-expanded={allOpen} onClick={() => setOpen(allOpen ? new Set() : new Set(items.map((item) => item._key)))}>
            {allOpen ? l.closeAll : l.openAll}
          </Button>
        ) : null
      }
    >
      {items.length === 0 ? <p className="help">{empty ?? l.empty}</p> : null}
      <ol ref={root} className="flex flex-col gap-2">
        {items.map((item, index) => {
          const name = list.nameOf(index);
          const say = (s: string) => fill(s, { item: name });
          const closed = collapsible && !locked && !open.has(item._key);
          const bodyId = `${id}-${item._key}-body`;
          const summary = itemSummary(of, item.value, loaded);
          return (
            <li
              key={item._key}
              data-item-key={item._key}
              draggable={armed === item._key}
              onDragStart={(e) => {
                setDragged(item._key);
                // Some browsers start a drag only when it carries data.
                if (e.dataTransfer) {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', item._key);
                }
              }}
              onDragOver={(e) => {
                if (dragged !== null) e.preventDefault();
              }}
              onDrop={(e) => onDrop(e, index)}
              onDragEnd={() => {
                setDragged(null);
                setArmed(null);
              }}
              data-refused={refusedItems.has(item._key) ? '' : undefined}
              className={`li ${dragged === item._key ? 'opacity-50' : ''}`}
            >
              <div className="li-head">
                <button
                  type="button"
                  data-handle=""
                  aria-label={say(l.handle)}
                  onKeyDown={(e) => onHandleKey(e, index)}
                  onPointerDown={() => (locked ? undefined : setArmed(item._key))}
                  onPointerUp={() => setArmed(null)}
                  className="icbtn cursor-grab"
                >
                  <Icon name="grip" />
                </button>
                {collapsible ? (
                  <button
                    type="button"
                    className="li-sum"
                    aria-expanded={!closed}
                    aria-controls={bodyId}
                    onClick={() =>
                      setOpen((was) => {
                        const next = new Set(was);
                        if (closed) next.add(item._key);
                        else next.delete(item._key);
                        return next;
                      })
                    }
                  >
                    {/* Its name says what it does and which item; the summary it shows is part of it. */}
                    <span className="sr-only">{say(closed ? l.openItem : l.closeItem)}: </span>
                    <span className="li-num num" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span className="li-title">{summary ?? name}</span>
                    <Icon name={closed ? 'chevronDown' : 'chevronUp'} />
                  </button>
                ) : null}
                <span className="ml-auto flex">
                  {index > 0 ? (
                    <button type="button" className="icbtn" aria-label={say(l.moveUp)} onClick={() => move(index, index - 1)}>
                      <Icon name="chevronUp" />
                    </button>
                  ) : null}
                  {index < items.length - 1 ? (
                    <button type="button" className="icbtn" aria-label={say(l.moveDown)} onClick={() => move(index, index + 1)}>
                      <Icon name="chevronDown" />
                    </button>
                  ) : null}
                  <button type="button" className="icbtn" aria-label={say(l.remove)} onClick={() => remove(index)}>
                    <Icon name="close" />
                  </button>
                </span>
              </div>
              <div data-item-body="" className="li-body" id={bodyId} hidden={closed}>
                {of ? (
                  // A list inside an item is not the one the refusal named, nor a heading of the page.
                  <RefusedItems.Provider value={NONE}>
                    <ListHeading.Provider value="span">
                      {/* An item has no fields beside it; a group inside it gives its own fields theirs. */}
                      <SiblingValues.Provider value={NO_SIBLINGS}>
                        <FieldInput field={of} id={`${id}-${item._key}`} label={name} value={item.value ?? undefined} onChange={(next) => list.replace(item._key, next ?? null)} />
                      </SiblingValues.Provider>
                    </ListHeading.Provider>
                  </RefusedItems.Provider>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="acts">
        <Button ref={addButton} size="sm" onClick={add} disabled={list.full}>
          <Icon name="plus" />
          {l.add}
        </Button>
      </div>
    </ListFrame>
  );
}
