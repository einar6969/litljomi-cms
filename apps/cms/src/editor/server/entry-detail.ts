import 'server-only';
import { PUBLICATION_STATUS_COLUMNS, type PublicationStatusRow } from '@/editor/publish/status';
import type { SupabaseClient } from '@/lib/supabase/types';

export type EntryDetail = {
  tenant_id: string;
  type: string;
  slug: string | null;
  data: unknown;
  schema_version: number;
  draft_version: number;
  /** The draft version that is published now; null when the entry is not published. */
  published_draft_version: number | null;
  first_published_at: string | null;
  status: 'draft' | 'published' | 'changed' | 'archived';
  /** Whether the entry is its type's singleton entry (`cms.entries.singleton`). Absent from a database before 20261211120100. */
  singleton?: boolean;
  /** An editor chose the slug before the first publication, so it doesn't follow the title. Absent from a database before 20270106100000. */
  slug_chosen?: boolean;
};

/**
 * One entry and its draft data, read with the editor's own session through
 * `api.entry_detail_by_id` (§4.6: no view carries `data`). RLS decides what is visible. The row is
 * not yet held to a tenant: a caller that reads before it has resolved the tenant checks
 * `tenant_id` itself and treats any other tenant's row as none (`readEntryDetail` does both). The
 * call's `error` and `status` are the caller's to handle.
 */
export async function readEntryRow(client: SupabaseClient, entryId: string) {
  const result = await client.rpc('entry_detail_by_id', { p_entry_id: entryId });
  return { error: result.error, status: result.status, data: result.data as EntryDetail | null };
}

/**
 * As `readEntryRow`, held to the tenant the caller resolved: a row of another tenant reads as none.
 */
export async function readEntryDetail(client: SupabaseClient, entryId: string, tenantId: string) {
  const { error, status, data: row } = await readEntryRow(client, entryId);
  return { error, status, data: row?.tenant_id === tenantId ? row : null };
}

/**
 * The entry's `api.publication_status` row (null: no request yet), read with the editor's session
 * for the publish panel's first state: the same read the panel makes in the browser. Undefined
 * when the read fails, so the panel reads it itself.
 */
export async function readPublicationStatus(client: SupabaseClient, tenantId: string, entryId: string): Promise<PublicationStatusRow | null | undefined> {
  // The tenant narrows nothing the entry does not: it lets the view read one tenant's deliveries.
  const { data, error } = await client.from('publication_status').select(PUBLICATION_STATUS_COLUMNS).eq('tenant_id', tenantId).eq('entry_id', entryId).maybeSingle();
  return error ? undefined : ((data as PublicationStatusRow | null) ?? null);
}
