'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

// The start page and the lists after the browser's „back“: Next shows the page it kept, as it was before an
// entry was opened or a type confirmed. The server gives each drawing a stamp of its own; the same stamp mounted
// again is a kept page, which is read again. Scroll and focus stay where they are.

/** The drawings this tab has shown. In memory alone: a page loaded anew is read anew. */
const shown = new Set<string>();

export function KeptPage({ stamp }: { stamp: string }) {
  const router = useRouter();
  // Asked once for a return, though the effect runs twice as it mounts in development.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (shown.has(stamp)) {
      if (asked.current !== stamp) router.refresh();
      asked.current = stamp;
      return undefined;
    }
    // Noted a moment later: an effect that is run twice as it mounts (development) is not a return.
    const noted = setTimeout(() => shown.add(stamp));
    return () => clearTimeout(noted);
  }, [stamp, router]);
  return null;
}
