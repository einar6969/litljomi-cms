import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReferenceOption } from '@/editor/server/reference-options';
import { loadReferenceOptions } from '../reference-loader';
import { useEditorTenant } from '../tenant-context';

type Read = {
  loaded: LoadedReferences | null;
  failure: 'auth' | 'error' | null;
  retry: () => void;
  /** Keeps entries the picker found past the first page, so what was chosen is known at once. */
  keep: (options: readonly ReferenceOption[]) => void;
};

export type LoadedReferences = {
  /** The types' entries by title, at most the first page of them; `truncated`: there are more. */
  options: ReferenceOption[];
  truncated: boolean;
  facets: string[];
  /** Those, and the ones the field holds from past the first page. */
  byId: ReadonlyMap<string, ReferenceOption>;
  /** The entry is known not to be there: in the trash, or deleted. False while it is still being asked for. */
  isGone: (id: string) => boolean;
};

/** How many entries are asked for by id in one request (MAX_REFERENCE_IDS, editor/server/reference-options.ts). */
const IDS_AT_ONCE = 50;

/** The stored value of a reference: the standard entry reference (§4.3). */
export type ReferenceValue = { _ref: string; _kind: 'entry' };

/** The entry a stored value refers to, or null when it holds no reference. */
export const refOf = (value: unknown): string | null => {
  if (typeof value !== 'object' || value === null) return null;
  const { _ref, _kind } = value as Partial<ReferenceValue>;
  return typeof _ref === 'string' && _kind === 'entry' ? _ref : null;
};

/**
 * The entries a reference may point to, read once as the field appears, with the form's other fields
 * that ask together (`loadReferenceOptions`). `loaded` is null until they are there, so that nothing is
 * claimed of a reference before. Without types nothing is read. `refs`: the entries the field holds.
 * One that is not among the first page, where there are more than that, is asked for by its id, and only
 * then said to be gone.
 */
export function useReferenceOptions(to: readonly string[], refs: readonly (string | null)[] = []): Read {
  return useReferenceOptionsIn(useEditorTenant().slug, to, refs);
}

/** The same for a tenant given by its slug, or none: for a field that reads entries only in a form (a text's links). */
export function useReferenceOptionsIn(tenantSlug: string | null, to: readonly string[], refs: readonly (string | null)[] = []): Read {
  const [answer, setAnswer] = useState<Pick<LoadedReferences, 'options' | 'truncated' | 'facets'> | null>(null);
  const [failure, setFailure] = useState<'auth' | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Entries past the first page, by id; null for one asked for that isn't there.
  const [past, setPast] = useState<ReadonlyMap<string, ReferenceOption | null>>(new Map());
  // The allowed types as a stable dependency (the descriptor's array is a new one each render).
  const types = to.join(',');
  useEffect(() => {
    if (types === '' || tenantSlug === null) return;
    let live = true;
    setFailure(null);
    loadReferenceOptions(tenantSlug, types.split(','))
      .then((result) => {
        if (!live) return;
        if (result.ok) setAnswer({ options: result.options, truncated: result.truncated, facets: result.facets });
        else setFailure(result.code === 'auth' ? 'auth' : 'error');
      })
      .catch(() => live && setFailure('error'));
    return () => {
      live = false;
    };
  }, [tenantSlug, types, attempt]);
  const loaded = useMemo((): LoadedReferences | null => {
    if (answer === null) return null;
    const byId = new Map(answer.options.map((option) => [option.id, option]));
    for (const [id, option] of past) if (option !== null && !byId.has(id)) byId.set(id, option);
    return { ...answer, byId, isGone: (id) => !byId.has(id) && (!answer.truncated || past.get(id) === null) };
  }, [answer, past]);

  const wanted = loaded === null ? '' : [...new Set(refs)].filter((id): id is string => id !== null && !loaded.byId.has(id) && !loaded.isGone(id)).join(',');
  useEffect(() => {
    if (wanted === '' || tenantSlug === null) return;
    let live = true;
    const ids = wanted.split(',');
    const parts = Array.from({ length: Math.ceil(ids.length / IDS_AT_ONCE) }, (_, i) => ids.slice(i * IDS_AT_ONCE, (i + 1) * IDS_AT_ONCE));
    Promise.all(parts.map((part) => loadReferenceOptions(tenantSlug, types.split(','), { ids: part })))
      .then((results) => {
        if (!live) return;
        const found = results.flatMap((result) => (result.ok ? result.options : []));
        const failed = results.find((result) => !result.ok);
        if (failed && !failed.ok) return setFailure(failed.code === 'auth' ? 'auth' : 'error');
        setPast((was) => new Map([...was, ...ids.map((id) => [id, found.find((option) => option.id === id) ?? null] as const)]));
      })
      .catch(() => live && setFailure('error'));
    return () => {
      live = false;
    };
  }, [tenantSlug, types, wanted, attempt]);

  return {
    loaded,
    failure,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
    keep: useCallback((options: readonly ReferenceOption[]) => setPast((was) => new Map([...was, ...options.map((option) => [option.id, option] as const)])), []),
  };
}
