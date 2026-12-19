'use client';

import { useEffect, useState } from 'react';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { usePreview } from './publish/PreviewButton';

type Props = {
  entryId: string;
  /** The id of the row's title link: what each action is about, for a screen reader. */
  titleId: string;
  /** The entry's address on the site (entry-url.ts `entrySiteUrl`); no "Afrita slóð" without it. */
  siteUrl: string | null;
  /** The type's field labels by key, to name the fields of a draft that cannot be previewed. */
  fieldLabels: Readonly<Record<string, string>>;
};

/** How long "Afrita slóð" shows its check after copying. */
const COPIED_MS = 1600;

/**
 * A list row's quiet actions (the Motion Lab's, Einar, 2026-11-16): "Forskoða", the entry page's
 * preview of the saved draft in a new tab (`usePreview`), and "Afrita slóð", the entry's address on
 * the site to the clipboard, for an entry that is on the site. They appear when the row is hovered
 * or holds the focus, without moving anything (app/styles, `.row-acts`). A copied address shows a
 * check that draws, and says "Slóð afrituð" to a screen reader; a preview that cannot open says why
 * under the title, as the entry's own button does.
 */
export function RowActions({ entryId, titleId, siteUrl, fieldLabels }: Props) {
  const { busy, notice, open } = usePreview({ entryId, unsaved: () => false, fieldLabels });
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const done = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(done);
  }, [copied]);

  const copy = async () => {
    if (!siteUrl) return;
    try {
      await navigator.clipboard.writeText(siteUrl);
      setCopied(true);
    } catch {
      // The clipboard refused (no permission): nothing was copied, and nothing claims it was.
    }
  };

  return (
    <>
      <span className="row-acts" data-active={busy || copied ? '' : undefined}>
        <button
          type="button"
          className="icbtn"
          aria-label={busy ? t.preview.openingLabel : t.preview.openLabel}
          aria-describedby={titleId}
          title={t.preview.open}
          disabled={busy}
          onClick={() => void open()}
        >
          <Icon name="arrowUpRight" />
        </button>
        {siteUrl ? (
          <button
            type="button"
            className="icbtn"
            aria-label={copied ? t.entries.linkCopied : t.entries.copyLink}
            aria-describedby={titleId}
            title={t.entries.copyLink}
            onClick={() => void copy()}
          >
            {copied ? (
              <svg className="ic ic-line ic-drawn" viewBox="0 0 24 24" aria-hidden="true">
                <path pathLength={1} d="M4 12.5 9 17.5 20 6.5" />
              </svg>
            ) : (
              <Icon name="link" />
            )}
          </button>
        ) : null}
        {/* A live region without the status role: a list has one per row, and the page's status is the editor's. */}
        <span className="sr-only" aria-live="polite">
          {copied ? t.entries.linkCopied : ''}
        </span>
      </span>
      {notice ? (
        <Notice tone="error" role="alert">
          {notice}
        </Notice>
      ) : null}
    </>
  );
}
