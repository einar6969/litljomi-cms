'use client';

import { useEffect, useMemo, useState } from 'react';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { readFilePublication } from './publication-reads';
import { badgeOf, DETAILS_SAVED_EVENT, type Badge, type FileRow } from './publication-state';
import { usePolled, type PollPace } from './use-polled';

const paceOf = (rows: readonly FileRow[]): PollPace => {
  const badges = rows.map(badgeOf);
  return badges.includes('pending') ? 'soon' : badges.includes('problem') ? 'seldom' : false;
};

/**
 * The library's badges (stage 6, variant 2), by file id: the tenant's files with recent activity, as
 * the page read them (`initial`), read again while one is on its way (and seldom while one is late),
 * and at once after a save or an undo in a file's panel (`DETAILS_SAVED_EVENT`). Null `tenantId`: the
 * tenant's automatic releases are off, or could not be read, and no card has a badge.
 */
export function useLibraryBadges(tenantId: string | null, initial: readonly FileRow[]): ReadonlyMap<string, Badge> {
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (tenantId === null) return;
    const saved = () => setRun((n) => n + 1);
    window.addEventListener(DETAILS_SAVED_EVENT, saved);
    return () => window.removeEventListener(DETAILS_SAVED_EVENT, saved);
  }, [tenantId]);
  const { value } = usePolled<readonly FileRow[]>(() => readFilePublication(createBrowserEditorClient(), tenantId!, undefined), {
    run,
    initial,
    pace: (rows) => (tenantId === null ? false : paceOf(rows)),
  });
  return useMemo(() => new Map(tenantId === null ? [] : value.map((row) => [row.asset_id, badgeOf(row)] as const)), [value, tenantId]);
}
