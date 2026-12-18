'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** A phone's width (docs/design-system.md, "Breakpoints"): collection dialogs fill the screen, panels are sheets. */
export const PHONE = '(max-width: 767px)';

/** Whether a media query matches now; `server` is the answer before the page has loaded. */
export function useMedia(query: string, server = false): boolean {
  const subscribe = useCallback(
    (change: () => void) => {
      // jsdom has no media queries.
      const list = window.matchMedia?.(query);
      list?.addEventListener('change', change);
      return () => list?.removeEventListener('change', change);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(query).matches ?? server,
    () => server,
  );
}
