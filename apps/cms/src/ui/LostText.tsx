'use client';

import { useEffect, useState, type ClipboardEvent } from 'react';
import { isSingular } from '@/editor/overview';
import { withoutPreviewMarks } from '@litljomi/cms-sdk/src/marks.ts';
import { t } from '@/i18n/is';
import { Icon } from './Icon';

/**
 * What a paste into a text of at most `limit` characters keeps and what it has no room for: the
 * pasted text is cut where the room ends, never the text already there. Line breaks in a one-line
 * field become spaces first, as the field itself would make them.
 */
export function fitPaste({ value, start, end, pasted, limit, oneLine }: { value: string; start: number; end: number; pasted: string; limit: number; oneLine: boolean }): { next: string; lost: string } {
  const text = oneLine ? pasted.replace(/[\r\n]+/g, ' ') : pasted;
  const room = Math.max(0, limit - (value.length - (end - start)));
  let fits = text.slice(0, room);
  // Never half of a character of two units (an emoji): the database refuses a lone half, and with it
  // every later save of the entry. It goes whole to what did not fit.
  if (fits.length < text.length && /[\uD800-\uDBFF]$/.test(fits)) fits = fits.slice(0, -1);
  return { next: value.slice(0, start) + fits + value.slice(end), lost: text.slice(fits.length) };
}

/**
 * For an input with a hard limit (a draft's own bound, a column of the library): a paste that does
 * not fit is cut by this, not silently by the browser, and what did not fit is kept to be shown
 * (`LostText`) until the next paste or until it is closed. The input keeps its `maxLength`, which
 * stops typing at the limit, where nothing is lost: the key simply writes nothing.
 *
 * `about` names what the input holds where one control is shown for more than one thing (an image's alt
 * text, say): what did not fit is forgotten when it changes, so it is never said of another.
 */
export function useLostPaste(limit: number | undefined, oneLine = true, about = '') {
  const [lost, setLost] = useState<string | null>(null);
  const [heldAbout, setHeldAbout] = useState(about);
  if (heldAbout !== about) {
    setHeldAbout(about);
    setLost(null);
  }
  /** The input's `onPaste`, for the input whose text `onChange` sets. */
  const taking = (onChange: (next: string) => void) => (event: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const input = event.currentTarget;
    const text = event.clipboardData?.getData('text') ?? '';
    // Copied from a preview: the invisible marks of its texts stay behind.
    const pasted = withoutPreviewMarks(text);
    if (limit === undefined && pasted === text) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const fit = fitPaste({ value: input.value, start, end, pasted, limit: limit ?? Infinity, oneLine });
    if (fit.lost === '' && pasted === text) {
      setLost(null);
      return;
    }
    event.preventDefault();
    setLost(fit.lost === '' ? null : fit.lost);
    // All of it fits: put in as the browser's own paste would, so the caret and the undo stay right.
    const own = oneLine ? pasted.replace(/[\r\n]+/g, ' ') : pasted;
    if (fit.lost === '' && document.execCommand?.('insertText', false, own)) return;
    onChange(fit.next);
  };
  return { taking, lost, forget: () => setLost(null) };
}

/**
 * What a paste had no room for, under its field: how much, the text itself, selectable, and a button
 * that copies it. A notice in the warning's colours; it stays until it is closed or the next paste.
 */
export function LostText({ text, onDismiss, testId }: { text: string | null; onDismiss: () => void; testId?: string }) {
  const g = t.editor.guide;
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [text]);
  if (text === null) return null;
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => undefined,
    );
  };
  return (
    <div className="lost" role="group" aria-live="polite" data-testid={testId}>
      <span className="fnote">
        <Icon name="warning" />
        <span>{(isSingular(text.length) ? g.cutOne : g.cutMany).replace('{n}', String(text.length))}</span>
      </span>
      <textarea className="lost-text" readOnly rows={2} value={text} aria-label={g.cutCopy} onFocus={(e) => e.currentTarget.select()} />
      <span className="acts">
        <button type="button" className="lnk" onClick={copy}>
          {copied ? g.cutCopied : g.cutCopy}
        </button>
        <button type="button" className="lnk" onClick={onDismiss}>
          {g.cutDismiss}
        </button>
      </span>
    </div>
  );
}
