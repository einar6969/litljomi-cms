'use client';

import { useEffect, useState, type ClipboardEvent } from 'react';
import { t } from '@/i18n/is';
import { Icon } from './Icon';

/** „1 stafur“, „21 stafur“, but „11 stafir“. */
const takesSingular = (n: number): boolean => n % 10 === 1 && n % 100 !== 11;

/**
 * What a paste into a text of at most `limit` characters keeps and what it has no room for: the
 * pasted text is cut where the room ends, never the text already there. Line breaks in a one-line
 * field become spaces first, as the field itself would make them.
 */
export function fitPaste({ value, start, end, pasted, limit, oneLine }: { value: string; start: number; end: number; pasted: string; limit: number; oneLine: boolean }): { next: string; lost: string } {
  const text = oneLine ? pasted.replace(/[\r\n]+/g, ' ') : pasted;
  const room = Math.max(0, limit - (value.length - (end - start)));
  const fits = text.slice(0, room);
  return { next: value.slice(0, start) + fits + value.slice(end), lost: text.slice(fits.length) };
}

/**
 * For an input with a hard limit (a draft's own bound, a column of the library): a paste that does
 * not fit is cut by this, not silently by the browser, and what did not fit is kept to be shown
 * (`LostText`) until the next paste or until it is closed. The input keeps its `maxLength`, which
 * stops typing at the limit, where nothing is lost: the key simply writes nothing.
 */
export function useLostPaste(limit: number | undefined, oneLine = true) {
  const [lost, setLost] = useState<string | null>(null);
  /** The input's `onPaste`, for the input whose text `onChange` sets. */
  const taking = (onChange: (next: string) => void) => (event: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (limit === undefined) return;
    const input = event.currentTarget;
    const pasted = event.clipboardData?.getData('text') ?? '';
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const fit = fitPaste({ value: input.value, start, end, pasted, limit, oneLine });
    if (fit.lost === '') {
      setLost(null);
      return;
    }
    event.preventDefault();
    setLost(fit.lost);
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
        <span>{(takesSingular(text.length) ? g.cutOne : g.cutMany).replace('{n}', String(text.length))}</span>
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
