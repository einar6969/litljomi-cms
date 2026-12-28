'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { readFilePublication } from './publication-reads';
import { badgeOf, DETAILS_SAVED_EVENT, type Badge, type FileRow } from './publication-state';
import { usePolled, type PollPace } from './use-polled';

/** Soon while one is on its way, seldom while one is late and still tried; a final one is tried no more. */
export const paceOf = (rows: readonly FileRow[]): PollPace => {
  const tracked = rows.filter((r) => r.tracked);
  return tracked.some((r) => r.state === 'pending') ? 'soon' : tracked.some((r) => r.state === 'problem') ? 'seldom' : false;
};

/** The newer of two reads of each file, by its details version; a file only one of them has, as it has it. */
export function newest(server: readonly FileRow[], client: ReadonlyMap<string, FileRow>): FileRow[] {
  const byId = new Map(server.map((r) => [r.asset_id, r] as const));
  for (const [id, row] of client) {
    const other = byId.get(id);
    if (other === undefined || row.version > other.version) byId.set(id, row);
  }
  return [...byId.values()];
}

/**
 * The library's badges (stage 6, variant 2), by file id: the tenant's files with recent activity, as
 * the page read them (`initial`), read again while one is on its way (and seldom while one is late),
 * and at once after a save or an undo in a file's panel (`DETAILS_SAVED_EVENT`). A newer server read
 * (the page read again) is taken over, but never over a row this page read of a later version. Null
 * `tenantId`: the tenant's automatic releases are off, or could not be read, and no card has a badge.
 */
export function useLibraryBadges(tenantId: string | null, initial: readonly FileRow[]): ReadonlyMap<string, Badge> {
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (tenantId === null) return;
    const saved = () => setRun((n) => n + 1);
    window.addEventListener(DETAILS_SAVED_EVENT, saved);
    return () => window.removeEventListener(DETAILS_SAVED_EVENT, saved);
  }, [tenantId]);
  // What this page read itself, by file: kept over an older server read.
  const clientRows = useRef(new Map<string, FileRow>());
  const { value } = usePolled<readonly FileRow[]>(
    async () => {
      const rows = await readFilePublication(createBrowserEditorClient(), tenantId!, undefined);
      for (const row of rows) clientRows.current.set(row.asset_id, row);
      return rows;
    },
    { run, initial, pace: (rows) => (tenantId === null ? false : paceOf(newest(rows, clientRows.current))) },
  );
  return useMemo(
    () => new Map(tenantId === null ? [] : newest(value, clientRows.current).map((row) => [row.asset_id, badgeOf(row)] as const)),
    [value, tenantId],
  );
}
