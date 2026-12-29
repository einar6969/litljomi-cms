'use client';

import { createBrowserEditorClient } from '@/lib/supabase/browser';
import type { HistoryCursor, HistoryPage } from '../history';
import type { PublicationStatusRow } from '../publish/status';
import { readReplaced, type ReplacedDraft } from '../replaced';
import { readHistory } from '../revisions';

/**
 * A page of an entry's history, read in the browser with the editor's own session: the first again after
 * a publish or a withdrawal this page saw, and each „Sýna eldri“. Rejects when it could not be read,
 * also when the entry is no longer the reader's to see.
 */
export async function loadHistoryPage(tenantId: string, entryId: string, before: HistoryCursor | null = null): Promise<HistoryPage> {
  const page = await readHistory(createBrowserEditorClient(), tenantId, entryId, before);
  if (!page) throw new Error('entry_history: none');
  return page;
}

/** The entry's replaced drafts, read in the browser with the editor's own session. Rejects when they could not be read. */
export async function loadReplacedDrafts(tenantId: string, entryId: string): Promise<ReplacedDraft[]> {
  return readReplaced(createBrowserEditorClient(), tenantId, entryId);
}

/** The entry's last committed request (the history's `site`), for `usePublication`; the shortest page there is. */
export async function loadCommittedRequest(entryId: string, tenantId?: string): Promise<PublicationStatusRow | null> {
  const page = tenantId === undefined ? null : await readHistory(createBrowserEditorClient(), tenantId, entryId, null, 1);
  if (!page) throw new Error('entry_history: none');
  return page.site;
}
