import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReferenceOption } from '@/editor/server/reference-options';
import { loadReferenceOptions } from '../reference-loader';
import { useEditorTenant } from '../tenant-context';

type Read = { loaded: LoadedReferences | null; failure: 'auth' | 'error' | null; retry: () => void };

export type LoadedReferences = { options: ReferenceOption[]; truncated: boolean; facets: string[]; byId: ReadonlyMap<string, ReferenceOption> };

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
 * claimed of a reference before. Without types nothing is read.
 */
export function useReferenceOptions(to: readonly string[]): Read {
  return useReferenceOptionsIn(useEditorTenant().slug, to);
}

/** The same for a tenant given by its slug, or none: for a field that reads entries only in a form (a text's links). */
export function useReferenceOptionsIn(tenantSlug: string | null, to: readonly string[]): Read {
  const [answer, setAnswer] = useState<Omit<LoadedReferences, 'byId'> | null>(null);
  const [failure, setFailure] = useState<'auth' | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);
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
  const loaded = useMemo(() => answer && { ...answer, byId: new Map(answer.options.map((option) => [option.id, option])) }, [answer]);
  return { loaded, failure, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}
