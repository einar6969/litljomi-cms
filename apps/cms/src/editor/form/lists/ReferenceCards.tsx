'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AssetCrop } from '@/editor/media/asset-view';
import type { ReferenceOption } from '@/editor/server/reference-options';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Menu, MenuItem, MenuSeparator } from '@/ui/Menu';
import { Notice } from '@/ui/Notice';
import type { FieldProps } from '../field-registry';
import { loadReferenceOptions } from '../reference-loader';
import { useRefusedItems } from '../refused-items';
import { useEditorTenant } from '../tenant-context';
import { Grip, useDragOrder, useSettle } from './drag-order';
import { CARD_RATIO, EntryName, EntryPicker } from './EntryPicker';
import { ListFrame, useFocusItem } from './ListFrame';
import { fill, useListItems } from './list-items';
import { sharedTitles } from './reference-cards';

type ReferenceValue = { _ref: string; _kind: 'entry' };
type Loaded = { options: ReferenceOption[]; truncated: boolean; facets: string[] };

const refOf = (value: unknown): string | null => (typeof value === 'object' && value !== null && (value as ReferenceValue)._kind === 'entry' ? (value as ReferenceValue)._ref : null);

/**
 * A list of references as cards (`view: 'cards'`): each entry's picture, title and place, and an empty
 * place to fill while there is room. A card opens the picker to choose another in its stead; its menu
 * moves it and takes it out. The entries come from the same route as the plain reference field's, read
 * once for all the form's fields that ask together, and nothing is claimed of a reference before they
 * are there: one they then don't hold is said to be gone, and stays until the editor decides.
 */
export function ReferenceCards({ id, label, required, value, onChange, of, min, max, words: given }: FieldProps) {
  const tenant = useEditorTenant();
  const words = given ?? t.editor.cards.words;
  const list = useListItems<ReferenceValue>({ value, onChange, max, label: of?.label ?? label });
  const root = useRef<HTMLOListElement>(null);
  const drag = useDragOrder({ root, axis: 'grid', gap: 12, onMove: list.move });
  useSettle(root, list.items.map((item) => item._key).join());
  const focusItem = useFocusItem(root);
  const refused = useRefusedItems();

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<'auth' | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const types = (of?.to ?? []).join(',');
  useEffect(() => {
    let live = true;
    setFailure(null);
    void loadReferenceOptions(tenant.slug, types === '' ? [] : types.split(',')).then((result) => {
      if (!live) return;
      if (result.ok) setLoaded({ options: result.options, truncated: result.truncated, facets: result.facets });
      else setFailure(result.code === 'auth' ? 'auth' : 'error');
    });
    return () => {
      live = false;
    };
  }, [tenant.slug, types, attempt]);
  const byId = useMemo(() => new Map(loaded?.options.map((option) => [option.id, option])), [loaded]);
  const shared = useMemo(() => sharedTitles(loaded?.options ?? []), [loaded]);

  /**
   * The place being filled: an item's key, or null for a new one. `opening` tells one opening of the
   * picker from the next: a picker that is still closing is not the one just asked for.
   */
  const [picking, setPicking] = useState<{ key: string | null; opening: number } | null>(null);
  const openings = useRef(0);
  const opener = useRef<HTMLElement | null>(null);
  const pick = (key: string | null, from: HTMLElement | null) => {
    opener.current = from;
    setPicking({ key, opening: (openings.current += 1) });
  };
  const cardOf = (key: string) => root.current?.querySelector<HTMLElement>(`:scope > [data-item-key="${CSS.escape(key)}"] .pic`) ?? null;

  const nameFor = (index: number): string => {
    const ref = refOf(list.items[index]?.value);
    const option = ref === null ? undefined : byId.get(ref);
    return option ? `${list.nameOf(index)}: ${option.title ?? t.entries.untitled}` : list.nameOf(index);
  };
  const remove = (index: number) => {
    const neighbour = list.items[index + 1] ?? list.items[index - 1];
    list.remove(index);
    if (neighbour) focusItem(neighbour._key, '.pic');
    else focusItem(null, '.pic-new');
  };

  return (
    <ListFrame id={id} label={label} required={required} min={min} max={max} list={list} focusItem={(key) => focusItem(key, '.pic')}>
      <ol ref={root} className="pics pics-cards" data-places={max}>
        {list.items.map((item, index) => {
          const ref = refOf(item.value);
          const option = ref === null ? undefined : byId.get(ref);
          const gone = loaded !== null && ref !== null && !option;
          return (
            <li
              key={item._key}
              data-item-key={item._key}
              data-dragging={drag.dragging === item._key ? '' : undefined}
              data-refused={refused.has(item._key) ? '' : undefined}
              onPointerDown={(e) => drag.start(e, index)}
            >
              <button
                type="button"
                className="pic"
                aria-haspopup="dialog"
                aria-label={`${nameFor(index)}${gone ? `. ${loaded.truncated ? t.editor.reference.notListed : t.editor.cards.missing}` : ''}${option?.status === 'draft' ? `. ${t.editor.cards.unpublished}` : ''}. ${words.replace}`}
                disabled={loaded === null}
                onClick={(e) => {
                  if (!drag.justDragged()) pick(item._key, e.currentTarget);
                }}
              >
                <AssetCrop tenantSlug={tenant.slug} id={option?.media ?? null} ratio={CARD_RATIO}>
                  <span className="pic-n num" aria-hidden="true">
                    {index + 1}
                  </span>
                </AssetCrop>
                {option ? (
                  <EntryName option={option} shared={shared} lines={3} />
                ) : gone && loaded.truncated ? (
                  <span className="entry-name entry-fact">{t.editor.reference.notListed}</span>
                ) : gone || (loaded !== null && ref === null) ? (
                  <span className="entry-name entry-gone" title={t.editor.cards.missingHelp}>
                    {t.editor.cards.missing}
                  </span>
                ) : (
                  <span className="entry-name entry-fact">{failure === null ? t.editor.reference.loading : list.nameOf(index)}</span>
                )}
              </button>
              {/* A press on the tools is not a drag of the card. */}
              <span className="pic-tools" onPointerDown={(e) => e.stopPropagation()}>
                <Grip name={nameFor(index)} index={index} drag={drag} move={list.move} />
                <Menu label={fill(t.editor.list.more, { item: nameFor(index) })}>
                  <MenuItem disabled={loaded === null} onSelect={() => pick(item._key, cardOf(item._key))}>
                    {words.replace}
                  </MenuItem>
                  {index > 1 ? <MenuItem onSelect={() => list.move(index, 0)}>{t.editor.list.first}</MenuItem> : null}
                  <MenuItem disabled={index === 0} onSelect={() => list.move(index, index - 1)}>
                    {t.editor.list.forward}
                  </MenuItem>
                  <MenuItem disabled={index === list.items.length - 1} onSelect={() => list.move(index, index + 1)}>
                    {t.editor.list.back}
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem danger onSelect={() => remove(index)}>
                    {words.remove}
                  </MenuItem>
                </Menu>
              </span>
            </li>
          );
        })}
        {list.full ? null : (
          <li>
            <button type="button" className="pic-new" style={{ aspectRatio: String(CARD_RATIO) }} aria-haspopup="dialog" aria-label={`${label}: ${words.choose}`} disabled={loaded === null} onClick={(e) => pick(null, e.currentTarget)}>
              <Icon name="plus" size={20} />
              {words.choose}
            </button>
          </li>
        )}
      </ol>
      {drag.layer}
      {failure ? (
        <Notice as="div" tone="error" role="alert">
          <p>{failure === 'auth' ? t.editor.signedOut : t.editor.reference.loadError}</p>
          <div className="note-acts">
            <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
              {t.editor.retry}
            </Button>
          </div>
        </Notice>
      ) : null}
      {picking && loaded ? (
        <EntryPicker
          key={picking.opening}
          title={picking.key === null ? words.choose : words.replace}
          sub={picking.key === null ? label : `${label}, ${nameFor(list.items.findIndex((item) => item._key === picking.key))}`}
          words={words}
          options={loaded.options}
          facets={loaded.facets}
          truncated={loaded.truncated}
          taken={list.items.map((item) => refOf(item.value)).filter((ref): ref is string => ref !== null)}
          room={picking.key !== null || max === undefined ? 1 : max - list.items.length}
          returnFocus={opener}
          onClosed={() => setPicking((now) => (now?.opening === picking.opening ? null : now))}
          onPick={(ids) => {
            const values = ids.map((ref): ReferenceValue => ({ _ref: ref, _kind: 'entry' }));
            if (picking.key !== null) list.replace(picking.key, values[0]!);
            else {
              const [first] = list.add(values);
              // The place it filled may be gone, so the first of the new cards takes the focus.
              if (first !== undefined) focusItem(first, '.pic');
            }
          }}
        />
      ) : null}
    </ListFrame>
  );
}
