import { useEffect, useRef, useState } from 'react';

const NO_PAGES: readonly string[] = [];

/**
 * The other pages „Forskoða“ can open (`PreviewPages`), as the page read them, and read again when the
 * entry may have moved to others: once its saved `place` (the date its type is ordered by) or its published
 * version is another. `set` takes the pages a refused preview answered with. The newest answer wins, and
 * one that fails keeps what is shown.
 */
export function usePreviewPages({ entryId, initial = NO_PAGES, place, publishedVersion, load }: {
  entryId: string | null;
  initial?: readonly string[];
  /** Undefined for a type whose entry has one place always (a single page): nothing is read again. */
  place: unknown;
  publishedVersion: number | null;
  load: ((entryId: string) => Promise<readonly string[] | null>) | undefined;
}): { pages: readonly string[]; set: (pages: readonly string[]) => void } {
  const [pages, setPages] = useState(initial);
  const at = JSON.stringify([place ?? null, publishedVersion]);
  const readAt = useRef(at);
  const read = useRef(0);
  useEffect(() => {
    if (entryId === null || load === undefined || readAt.current === at) return;
    readAt.current = at;
    const mine = ++read.current;
    load(entryId)
      .then((now) => {
        if (now !== null && mine === read.current) setPages(now);
      })
      .catch(() => undefined);
  }, [entryId, at, load]);
  const [set] = useState(() => (now: readonly string[]) => {
    read.current++;
    setPages(now);
  });
  return { pages, set };
}
