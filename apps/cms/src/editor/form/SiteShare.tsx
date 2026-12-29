'use client';

import { useEffect, useState } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { useHydrated } from '@/ui/useHydrated';

/** How long „Slóð afrituð“ stands in the button after a copy. */
const COPIED_MS = 1600;

/** Whether this browser can hand an address to the system's share sheet. */
function canShare(data: ShareData): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  try {
    return typeof navigator.canShare === 'function' ? navigator.canShare(data) : true;
  } catch {
    return false;
  }
}

/**
 * At the site line, once the site has confirmed the publication (ST-02): „Afrita slóð“, the entry's
 * address on the site to the clipboard, and „Deila“, the same address to the browser's own share sheet.
 * Quiet buttons: the view keeps its one filled action. „Deila“ is there only where the browser can
 * share (never on the server, so it comes once the page has hydrated). A copy says „Slóð afrituð“ in
 * the button, and politely to a screen reader in a region of its own beside it, which is empty
 * otherwise; a clipboard that refuses copies nothing and nothing says it did, as in a list's row. A share sheet that is closed is no error, and one that fails says nothing:
 * what was shared is the other app's to say.
 */
export function SiteShare({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const done = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(done);
  }, [copied]);
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Nothing was copied, and nothing claims it was.
    }
  };
  const data: ShareData = { title, url };
  const shares = useHydrated() && canShare(data);
  const share = async () => {
    try {
      await navigator.share(data);
    } catch {
      // The sheet was closed, or the browser refused: nothing was shared, and nothing claims it was.
    }
  };
  return (
    <span className="pub-share">
      <Button variant="quiet" size="sm" onClick={() => void copy()}>
        <Icon name={copied ? 'check' : 'link'} />
        {copied ? t.entries.linkCopied : t.entries.copyLink}
      </Button>
      {/* Empty until a copy, so nothing is announced as the buttons arrive with the site's confirmation. */}
      <span className="sr-only" aria-live="polite">
        {copied ? t.entries.linkCopied : ''}
      </span>
      {shares ? (
        <Button variant="quiet" size="sm" onClick={() => void share()}>
          {t.publish.controls.share}
        </Button>
      ) : null}
    </span>
  );
}
