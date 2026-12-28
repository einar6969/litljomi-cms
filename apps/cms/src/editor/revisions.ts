import type { SupabaseClient } from '@/lib/supabase/types';
import { HISTORY_PAGE, type HistoryCursor, type HistoryPage } from './history';

/** The search parameter the entry page is opened with after a restore, so it can say so: the id of the version restored. */
export const RESTORED_PARAM = 'restored';

/**
 * A page of an entry's history (`api.entry_history`; decision 111), read with the editor's own session,
 * on the server with the page and in the browser after it: the first, or the one that starts at
 * `before`, the `next` of the page before it, passed back as the database wrote it. Null when the reader
 * is not the tenant's or the entry is not there. A database error is thrown, with its code only.
 */
export async function readHistory(client: SupabaseClient, tenantId: string, entryId: string, before: HistoryCursor | null = null, limit: number = HISTORY_PAGE): Promise<HistoryPage | null> {
  const { data, error } = await client.rpc('entry_history', { p_tenant_id: tenantId, p_entry_id: entryId, p_before_at: before?.at ?? null, p_before_id: before?.id ?? null, p_limit: limit });
  if (error) throw new Error(`entry_history: ${error.code}`);
  return data as HistoryPage | null;
}

/**
 * An account that published or withdrew an entry in its history and edits the tenant now, as
 * privileged/editors names it: its own name (null without one), or `litljomi` for an account marked as
 * Litljómi's, whose name is not given. Never an address.
 */
export type Publisher = { id: string; name: string | null; litljomi: boolean };
