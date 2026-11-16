'use client';

import { useEffect } from 'react';

/** How long the row an editor came back from stays marked (globals.css, `hub-return`). */
const MARK_MS = 1400;

/**
 * The return mark (docs/design/editor-craft.md section 3): an entry's way back to its list links to
 * `#e-<id>`, the id its row carries, so the list opens scrolled to it. On mount this reads the hash
 * once and marks that row, a neutral background that fades out; nothing is stored.
 */
export function ReturnMark() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id.startsWith('e-')) return;
    const row = document.getElementById(id);
    if (!row) return;
    row.setAttribute('data-return', '');
    const done = setTimeout(() => row.removeAttribute('data-return'), MARK_MS);
    return () => clearTimeout(done);
  }, []);
  return null;
}
