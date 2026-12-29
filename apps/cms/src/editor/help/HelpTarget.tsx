'use client';

import { useEffect } from 'react';

/** The attribute on the part of the page that the address names (pages.css marks it). */
export const HELP_TARGET = 'data-help-target';

/**
 * Marks the task the address names (`/help#ordering`), so the eye finds where a link landed. CSS's
 * own `:target` would do it, but a browser sets that only when it follows a fragment itself: after a
 * link from another page of the editor, which the router follows, the address has the fragment and
 * `:target` matches nothing. So the fragment is read when the page opens and whenever it changes.
 * Scrolling there is the browser's and the router's own, and needs nothing of this.
 */
export function HelpTarget() {
  useEffect(() => {
    const mark = () => {
      for (const marked of document.querySelectorAll(`[${HELP_TARGET}]`)) marked.removeAttribute(HELP_TARGET);
      let id = window.location.hash.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // A fragment that is no encoding of anything names nothing.
        return;
      }
      const named = id ? document.getElementById(id) : null;
      if (named?.closest('.page-help')) named.setAttribute(HELP_TARGET, '');
    };
    mark();
    window.addEventListener('hashchange', mark);
    return () => window.removeEventListener('hashchange', mark);
  }, []);
  return null;
}
