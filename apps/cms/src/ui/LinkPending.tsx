'use client';

import { useLinkStatus } from 'next/link';

/**
 * Inside a `<Link>`: a small spinner beside it while the page it opens is read (Einar, 2026-11-16).
 * It appears after 150 ms (globals.css, .link-pending), so a quick navigation shows nothing. Not a
 * route-level loading.tsx: that streams the page, and a missing entry would then answer 200, not 404.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <span aria-hidden="true" className="spin link-pending" /> : null;
}
