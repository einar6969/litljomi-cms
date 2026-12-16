'use client';

import { useRef, useState } from 'react';
import { AssetCrop } from '@/editor/media/asset-view';
import { LibraryPicker } from '@/editor/media/LibraryPicker';
import { imageValueOf, noRoomLine, type ImageValue } from '@/editor/media/picker-selection';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import type { FieldProps } from '../field-registry';
import { useRefusedItems } from '../refused-items';
import { useEditorTenant } from '../tenant-context';
import { Grip, useDragOrder, useSettle } from './drag-order';
import { ImagePanel } from './ImagePanel';
import { ListFrame, useFocusItem } from './ListFrame';
import { fill, useListItems } from './list-items';

/** A gallery's own shape, for images whose module names no frame. */
const DEFAULT_RATIO = 4 / 3;

/**
 * A list of images as a gallery (`view: 'gallery'`): each image in the site's own crop, numbered, with
 * a mark when it has no alt text, and a place for the next one while there is room. An image opens in
 * a panel, which steps through the others. Images are put in order by dragging (the whole picture with
 * a mouse, the handle with a finger), by the handle's arrow keys, or from the panel.
 */
export function GalleryList({ id, label, required, value, onChange, of, min, max }: FieldProps) {
  const tenant = useEditorTenant();
  const list = useListItems<ImageValue>({ value, onChange, max, label: of?.label ?? label });
  const root = useRef<HTMLOListElement>(null);
  const drag = useDragOrder({ root, axis: 'grid', gap: 12, onMove: list.move });
  useSettle(root, list.items.map((item) => item._key).join());
  const focusItem = useFocusItem(root);
  const refused = useRefusedItems();
  const [open, setOpen] = useState<string | null>(null);
  // Tells one opening of the panel from the next: one that is still closing is not the one just asked for.
  const [opening, setOpening] = useState(0);
  const [picking, setPicking] = useState(false);
  const [noRoom, setNoRoom] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const frame = of?.frames?.[0];
  const ratio = frame ? frame.width / frame.height : DEFAULT_RATIO;
  const at = list.items.findIndex((item) => item._key === open);
  const shown = list.items[at];
  const withoutAlt = list.items.filter((item) => item.value !== null && !item.value.alt?.trim()).length;
  const step = (to: number) => {
    const next = list.items[to];
    if (!next) return;
    setOpen(next._key);
    // The panel gives the focus back to the image it shows last.
    opener.current = root.current?.querySelector<HTMLElement>(`:scope > [data-item-key="${CSS.escape(next._key)}"] .pic`) ?? null;
  };
  const remove = (index: number) => {
    const neighbour = list.items[index + 1] ?? list.items[index - 1];
    setOpen(null);
    list.remove(index);
    if (neighbour) focusItem(neighbour._key, '.pic');
    else focusItem(null, '.pic-new');
  };

  return (
    <ListFrame id={id} label={label} required={required} min={min} max={max} list={list} focusItem={(key) => focusItem(key, '.pic')} aside={withoutAlt > 0 ? <span className="alt-missing">{fill(t.editor.gallery.altMissing, { n: withoutAlt })}</span> : null}>
      <ol ref={root} className="pics pics-gallery">
        {list.items.map((item, index) => {
          const name = list.nameOf(index);
          const alt = item.value?.alt?.trim() ?? '';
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
                aria-label={alt ? `${name}: ${alt}` : `${name}. ${t.editor.image.altMissing}`}
                onClick={(e) => {
                  if (drag.justDragged()) return;
                  opener.current = e.currentTarget;
                  setOpening((n) => n + 1);
                  setOpen(item._key);
                }}
              >
                <AssetCrop tenantSlug={tenant.slug} id={item.value?._ref ?? null} ratio={ratio}>
                  <span className="pic-n num" aria-hidden="true">
                    {index + 1}
                  </span>
                  {alt ? null : (
                    <span className="pic-alt" aria-hidden="true" title={t.editor.image.altMissing}>
                      <Icon name="warning" />
                    </span>
                  )}
                </AssetCrop>
              </button>
              <Grip name={name} index={index} drag={drag} move={list.move} className="pic-grip" />
            </li>
          );
        })}
        {list.full ? null : (
          <li>
            <button ref={addButton} type="button" className="pic-new" style={{ aspectRatio: String(ratio) }} aria-haspopup="dialog" onClick={() => setPicking(true)}>
              <Icon name="plus" size={20} />
              {t.editor.gallery.add}
            </button>
          </li>
        )}
      </ol>
      {drag.layer}
      {noRoom ? (
        <Notice tone="warning" data-testid="list-no-room">
          {noRoom}
        </Notice>
      ) : null}
      {shown ? (
        <ImagePanel
          key={opening}
          id={`${id}-${shown._key}`}
          label={list.nameOf(at)}
          sub={label}
          value={shown.value ?? undefined}
          frames={of?.frames}
          returnFocus={opener}
          onClosed={() => setOpen(null)}
          onChange={(next) => (next === undefined ? remove(at) : list.replace(shown._key, next as ImageValue))}
          top={
            <div className="panel-step">
              <button type="button" className="icbtn" aria-label={t.editor.gallery.previous} title={t.editor.gallery.previous} disabled={at === 0} onClick={() => step(at - 1)}>
                <Icon name="chevronLeft" />
              </button>
              <span className="num" aria-live="polite">
                {at + 1} / {list.items.length}
              </span>
              <button type="button" className="icbtn" aria-label={t.editor.gallery.next} title={t.editor.gallery.next} disabled={at === list.items.length - 1} onClick={() => step(at + 1)}>
                <Icon name="chevronRight" />
              </button>
            </div>
          }
          actions={
            <>
              <Button size="sm" variant="quiet" disabled={at === 0} onClick={() => list.move(at, at - 1)}>
                {t.editor.list.forward}
              </Button>
              <Button size="sm" variant="quiet" disabled={at === list.items.length - 1} onClick={() => list.move(at, at + 1)}>
                {t.editor.list.back}
              </Button>
            </>
          }
        />
      ) : null}
      {picking ? (
        <LibraryPicker
          mode="many"
          fieldLabel={label}
          returnFocus={addButton}
          onClose={() => setPicking(false)}
          onPick={(files) => {
            const keys = list.add(files.map((file) => imageValueOf(file)));
            setNoRoom(keys.length < files.length ? noRoomLine(keys.length) : null);
            // A list it filled has no add button for the picker to give the focus back to.
            if (keys[0] !== undefined && max !== undefined && list.items.length + keys.length >= max) focusItem(keys[0], '.pic');
          }}
        />
      ) : null}
    </ListFrame>
  );
}
