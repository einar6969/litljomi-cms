'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { InfoTip } from '@/ui/InfoTip';
import { fraction, moveFocal, percentOf, type FocalPoint } from './focal-point';

type Props = {
  /** The base of the ids inside: `${id}-focal`, `${id}-focal-help`, `${id}-preview`. */
  id: string;
  /**
   * A signed URL of the file's private thumbnail (§5.6), or of its original when it cannot have
   * one; never a public file. The point is a fraction of the shown image, so either gives the same.
   */
  url: string;
  alt: string;
  /** The saved focal point, or null when the asset has none. */
  focal: FocalPoint | null;
  /** Saves a new focal point, or null to remove it. */
  onSave: (focal: FocalPoint | null) => void;
  onImageError: () => void;
  /** In an image's panel: the explanation is behind an (i), under the image. */
  panel?: boolean;
  /**
   * In a panel: whether the tenant's automatic releases are on, so the (i) says the point reaches the
   * site within minutes; off or absent, at the next publish.
   */
  autoReleases?: boolean;
  /** Beside the clear button: the file panel's „Afturkalla“ for the focal point (stage 6). */
  aside?: ReactNode;
};

/** Arrow key presses closer together than this are saved once, after the last one. */
export const KEYBOARD_SAVE_DELAY_MS = 600;

const describe = (focal: FocalPoint | null) => {
  if (focal === null) return t.editor.image.focalNone;
  const { x, y } = percentOf(focal);
  return t.editor.image.focalAt.replace('{x}', String(x)).replace('{y}', String(y));
};

/**
 * The image with its focal point (§5.6), chosen with the pointer or the keyboard (Task 31 r3
 * Minor). A click saves the point clicked. The arrow keys move the point by 5 % (1 % with Shift),
 * starting from the centre when there is none; the moves are shown at once and saved once the keys
 * rest, or when the picker loses focus. The control is a button, so it is in the tab order and shows
 * the global focus ring; its description says where the point is, in words.
 *
 * The button is exactly the image's box, in the image's own proportions, whatever frame it stands in:
 * a click and the marker are both fractions of that box (`.focal-image`, media.css).
 */
export function FocalPointPicker({ id, url, alt, focal, onSave, onImageError, panel = false, autoReleases = false, aside = null }: Props) {
  // A keyboard move not saved yet; null when the shown point is the saved one.
  const [pending, setPending] = useState<FocalPoint | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = pending ?? focal;

  const cancelTimer = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancelTimer, []);

  const save = (point: FocalPoint | null) => {
    cancelTimer();
    setPending(null);
    onSave(point);
  };

  const flush = () => {
    if (pending !== null) save(pending);
  };

  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    // Enter and Space also click a button, with no pointer position (detail 0): not a choice.
    if (e.detail === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    save({ x: fraction(e.clientX - box.left, box.width), y: fraction(e.clientY - box.top, box.height) });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = moveFocal(shown, e.key, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    setPending(next);
    cancelTimer();
    timer.current = setTimeout(() => save(next), KEYBOARD_SAVE_DELAY_MS);
  };

  const helpId = `${id}-focal-help`;
  const clear =
    focal !== null || pending !== null ? (
      <Button size="sm" variant={panel ? 'quiet' : 'secondary'} onClick={() => save(null)}>
        {t.editor.image.clearFocal}
      </Button>
    ) : null;
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="focal-frame">
        <button
          id={`${id}-focal`}
          type="button"
          title={t.editor.image.focal}
          aria-label={t.editor.image.focalLabel}
          aria-describedby={helpId}
          onClick={onClick}
          onKeyDown={onKeyDown}
          onBlur={flush}
          className="focal-image"
        >
          <img data-testid={`${id}-preview`} src={url} alt={alt} onError={onImageError} />
          {shown !== null ? (
            <span
              aria-hidden="true"
              data-testid={`${id}-focal-marker`}
              className="absolute -m-[7px] size-3.5 rounded-full border-2 border-ink bg-canvas"
              style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%` }}
            />
          ) : null}
        </button>
      </div>
      <p id={helpId} className={panel ? 'sr-only' : 'help'}>
        <span data-testid={`${id}-focal-value`}>{describe(shown)}</span> {t.editor.image.focalHelp}
      </p>
      {panel ? (
        <div className="focal-line">
          <span className="help">{t.editor.image.focalShort}</span>
          <InfoTip label={t.editor.image.focalAbout}>
            {describe(shown)} {t.editor.image.focalHelp} {autoReleases ? t.editor.gallery.focalSharedSoon : t.editor.gallery.focalShared}
          </InfoTip>
          {clear}
          {aside}
        </div>
      ) : aside ? (
        <div className="focal-acts">
          {clear}
          {aside}
        </div>
      ) : (
        clear
      )}
    </div>
  );
}
