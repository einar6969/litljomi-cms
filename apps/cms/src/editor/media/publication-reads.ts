// The reads of stage 6's states (20261228100000_stage6_reads.sql), with whichever editor client the
// caller has: the server's for a page, the browser's while a state is on its way. Both are the editor's
// own session, so RLS decides every row, and every read names the tenant. A database error is thrown
// with its code only, never read as "nothing", and the caller claims nothing from it.
import type { SupabaseClient } from '@/lib/supabase/types';
import { OVERVIEW_STATUS_FIELDS, summarizeStatus, type OverviewStatusRow, type StatusSummary } from '../overview';
import { PUBLICATION_COLUMNS, type FileRow, type OrderRow } from './publication-state';

/** The files with recent activity of the tenant (`assetId` absent), or that one file. */
export async function readFilePublication(client: SupabaseClient, tenantId: string, assetId?: string): Promise<FileRow[]> {
  const args = assetId === undefined ? { p_tenant_id: tenantId } : { p_tenant_id: tenantId, p_asset_id: assetId };
  const { data, error } = await client.rpc('asset_publication', args).select(`asset_id, ${PUBLICATION_COLUMNS}`);
  if (error) throw new Error(`asset_publication: ${error.code}`);
  return (data ?? []) as FileRow[];
}

/** The order of one type of the tenant, or undefined when it has never been moved. */
export async function readOrderPublication(client: SupabaseClient, tenantId: string, type: string): Promise<OrderRow | undefined> {
  const { data, error } = await client.rpc('type_order_publication', { p_tenant_id: tenantId, p_type: type }).select(`type, ${PUBLICATION_COLUMNS}`);
  if (error) throw new Error(`type_order_publication: ${error.code}`);
  return ((data ?? []) as OrderRow[])[0];
}

/** The publication states of the given entries (`api.publication_status`), summarised as the overview does. */
export async function readEntriesProof(client: SupabaseClient, tenantId: string, entryIds: readonly string[]): Promise<StatusSummary> {
  if (entryIds.length === 0) return summarizeStatus([]);
  const { data, error } = await client.from('publication_status').select(OVERVIEW_STATUS_FIELDS.join(', ')).eq('tenant_id', tenantId).in('entry_id', [...entryIds]);
  if (error) throw new Error(`publication_status: ${error.code}`);
  return summarizeStatus((data ?? []) as unknown as OverviewStatusRow[]);
}
