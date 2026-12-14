'use client';

import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { HISTORY_COLUMNS, HISTORY_LIMIT, toSummary, type HistoryRow, type RevisionSummary } from '../revisions';

/**
 * An entry's published revisions, newest first, read again in the browser after a publish or an
 * unpublish this page saw settle: the same read of `api.revision_list` as the page's
 * (`loadRevisionHistory`), with the editor's own session (RLS), filtered to the page's tenant.
 */
export async function loadRevisions(tenantId: string, entryId: string, userId: string): Promise<RevisionSummary[]> {
  const { data, error } = await createBrowserEditorClient()
    .from('revision_list')
    .select(HISTORY_COLUMNS)
    .eq('entry_id', entryId)
    .eq('tenant_id', tenantId)
    .order('committed_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(HISTORY_LIMIT);
  if (error) throw new Error(`revision_list: ${error.code}`);
  return ((data ?? []) as HistoryRow[]).map((r) => toSummary(r, userId));
}
