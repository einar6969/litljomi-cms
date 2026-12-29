import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReferenceOption } from '@/editor/server/reference-options';
import { loadReferenceOptions } from '../reference-loader';
import { matchOptions } from './reference-cards';
import type { LoadedReferences } from './use-reference-options';

/** As the universal search waits after the last key (ui/SearchPalette.tsx). */
const DEBOUNCE_MS = 200;

/** The most pages (MAX_REFERENCE_PAGE, editor/server/reference-options.ts). */
const MAX_PAGE = 5;

type Asked = { q: string; facet: string; page: number };
type Found = Asked & { options: readonly ReferenceOption[]; truncated: boolean };

const same = (a: Asked, b: Asked) => a.q === b.q && a.facet === b.facet && a.page === b.page;

export type EntrySearch = {
  found: readonly ReferenceOption[];
  /** An answer is on its way; what is shown is the one before. */
  searching: boolean;
  failure: 'auth' | 'error' | null;
  retry: () => void;
  /** Shows the next page, or null when these are all. */
  more: (() => void) | null;
  /** There are more than can be shown at once: only a search reaches them. */
  capped: boolean;
};

/**
 * The entries the picker shows for what is typed and chosen. All of them in the browser's hands (up to
 * 200): it narrows them itself, at once. When there are more, the server does, 200 ms after the last
 * key, over every entry of the types; the answers before stay until the next is there, and an answer to
 * an earlier question is dropped.
 */
export function useEntrySearch(tenantSlug: string, types: readonly string[], loaded: Pick<LoadedReferences, 'options' | 'truncated'>, query: string, facet: string): EntrySearch {
  const { options, truncated } = loaded;
  const q = query.trim().replace(/\s+/g, ' ');
  const [paged, setPaged] = useState<Asked>({ q, facet, page: 1 });
  const page = paged.q === q && paged.facet === facet ? paged.page : 1;
  const asked: Asked = useMemo(() => ({ q, facet, page }), [q, facet, page]);
  const first: Found = useMemo(() => ({ q: '', facet: '', page: 1, options, truncated }), [options, truncated]);
  const [answer, setAnswer] = useState<Found | null>(null);
  const [failed, setFailed] = useState<(Asked & { code: 'auth' | 'error' }) | null>(null);
  const [attempt, setAttempt] = useState(0);
  const typesKey = types.join(',');
  // The first page unasked is what the field has read already.
  const known = same(asked, first);

  useEffect(() => {
    if (!truncated || known) return;
    let live = true;
    const timer = setTimeout(
      () => {
        loadReferenceOptions(tenantSlug, typesKey.split(','), asked)
          .catch(() => ({ ok: false as const, code: 'error' as const }))
          .then((result) => {
            if (!live) return;
            if (result.ok) {
              setFailed(null);
              setAnswer({ ...asked, options: result.options, truncated: result.truncated });
            } else setFailed({ ...asked, code: result.code === 'auth' ? 'auth' : 'error' });
          });
      },
      asked.page > 1 ? 0 : DEBOUNCE_MS,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [truncated, known, tenantSlug, typesKey, asked, attempt]);

  const local = useMemo(() => (truncated ? [] : matchOptions(options, query, facet)), [truncated, options, query, facet]);
  const retry = useCallback(() => {
    setFailed(null);
    setAttempt((n) => n + 1);
  }, []);
  if (!truncated) return { found: local, searching: false, failure: null, retry, more: null, capped: false };

  const shown = known ? first : (answer ?? first);
  const failure = failed !== null && !known && same(failed, asked) ? failed.code : null;
  const searching = !known && failure === null && !(answer !== null && same(answer, asked));
  const settled = !searching && failure === null;
  return {
    // Under a failure, what an earlier question found is no answer to this one.
    found: failure !== null && asked.page === 1 ? [] : shown.options,
    searching,
    failure,
    retry,
    more: settled && shown.truncated && page < MAX_PAGE ? () => setPaged({ q, facet, page: page + 1 }) : null,
    capped: settled && shown.truncated && page >= MAX_PAGE,
  };
}
