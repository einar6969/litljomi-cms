'use client';

import type { ImageSlot } from '@litljomi/cms-schema';
import { useEffect, useRef, useState } from 'react';
import { AssetCrop, usePictureSizes } from '@/editor/media/asset-view';
import { LibraryPicker } from '@/editor/media/LibraryPicker';
import { imageValueOf, type ImageValue } from '@/editor/media/picker-selection';
import { t } from '@/i18n/is';
import { AltMissing } from '@/ui/AltMissing';
import { Button } from '@/ui/Button';
import { describedByOf, FieldUnder } from '@/ui/Field';
import { LabelEnd } from '@/ui/LabelEnd';
import type { FieldProps } from '../field-registry';
import { tooSmall } from '../guide';
import { LockedAlt } from '../locked';
import { useEditorTenant } from '../tenant-context';
import { removedLine, useRemoved } from '../undo';
import { RemovedLine } from '../UndoLine';
import { imageAnchor } from './image-anchor';
import { ImagePanel } from './ImagePanel';

/**
 * An image the module names no frame for is not cut by the site but by whoever shows it, as a shared
 * link's image is: here as most of them do, around the middle of 1200 × 630.
 */
const DEFAULT_RATIO = 1200 / 630;

const imageOf = (value: unknown): ImageValue | null => (typeof value === 'object' && value !== null && (value as ImageValue)._kind === 'asset' ? (value as ImageValue) : null);

/**
 * An image with a fixed place on the site (`slot`) as a card: the page it is on, the image in that
 * page's crop, and while the field is empty, what the site shows there instead. The card opens the
 * image's controls in a panel, or, while it is empty, the library. A picture smaller than its place
 * is said to be so here, at the slot (MD-13), and again in its panel.
 */
export function ImageCard({ id, label, help, notices: given = [], value, onChange, frames, minWidth, minHeight, svg = false, slot }: FieldProps & { slot: ImageSlot }) {
  const tenant = useEditorTenant();
  const image = imageOf(value);
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const card = useRef<HTMLButtonElement>(null);
  // WR-15: an image removed in the panel can be taken back here, where the panel has closed to.
  const removal = useRemoved(value, onChange);
  const frame = frames?.[0];
  const ratio = frame ? frame.width / frame.height : DEFAULT_RATIO;
  const anchor = imageAnchor(id.replace(/^field-/, ''));
  // Asked for only where the field names a smallest size.
  const sized = image !== null && (minWidth !== undefined || minHeight !== undefined);
  const sizes = usePictureSizes(tenant.slug, sized ? [image._ref] : []);
  const small = image ? tooSmall({ minWidth, minHeight }, sizes.get(image._ref)) : null;
  const notices = small ? [...given, small] : given;

  // Opened by a shortcut from another form: straight to this image.
  useEffect(() => {
    if (window.location.hash !== `#${anchor}`) return;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    card.current?.scrollIntoView({ block: 'center' });
    card.current?.focus();
    if (image !== null) setOpen(true);
    // Once, as the form opens.
  }, []);

  const edit = () => (image ? setOpen(true) : setPicking(true));
  return (
    <div className="slot" id={anchor} role="group" aria-labelledby={`${id}-label`} aria-describedby={describedByOf(id, { help, notices })}>
      <div className="slot-head">
        <span className="help">{slot.page}</span>
        <h2 id={`${id}-label`}>{label}</h2>
        <LabelEnd id={id} />
      </div>
      <button ref={card} id={id} type="button" className="pic" aria-haspopup="dialog" aria-label={`${slot.page}, ${label}: ${image ? t.editor.gallery.edit : t.picker.confirmOne}`} onClick={edit}>
        <AssetCrop tenantSlug={tenant.slug} id={image?._ref ?? null} ratio={ratio} centred={!frame} empty={slot.emptyKind === 'video' ? 'play' : 'images'}>
          {image ? null : <span className="slot-empty">{slot.empty}</span>}
        </AssetCrop>
      </button>
      {image && !image.alt?.trim() && !image.decorative ? <AltMissing /> : null}
      <LockedAlt alt={image?.alt} />
      <FieldUnder id={id} help={help} notices={notices} />
      <div className="acts">
        <Button size="sm" aria-haspopup="dialog" aria-describedby={`${id}-label`} onClick={edit}>
          {image ? t.editor.gallery.edit : t.picker.confirmOne}
        </Button>
      </div>
      {open && image ? (
        <ImagePanel
          id={`${id}-panel`}
          label={label}
          sub={slot.page}
          value={image}
          frames={frames}
          minWidth={minWidth}
          minHeight={minHeight}
          svg={svg}
          returnFocus={card}
          removeLabel={slot.remove}
          onClosed={() => setOpen(false)}
          onChange={(next) => {
            if (next !== undefined) return onChange(next);
            setOpen(false);
            removal.remove(removedLine(label));
          }}
        />
      ) : null}
      <RemovedLine removed={removal.removed} announcement={removal.announcement} onUndone={() => card.current?.focus()} />
      {picking ? (
        <LibraryPicker mode="one" kind={svg ? 'image-svg' : 'image'} fieldLabel={`${slot.page}, ${label}`} returnFocus={card} onClose={() => setPicking(false)} onPick={([file]) => file && onChange(imageValueOf(file))} />
      ) : null}
    </div>
  );
}
