import 'server-only';
import { isEntryId } from '@/editor/entry-url';
import type { SupabaseClient } from '@/lib/supabase/types';

// The database's own rule for a slug (cms.entries: the check and entries_slug_length).
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 200;

/**
 * The id of the entry an editor URL's key names (editor/entry-url.ts). An id is returned as it is,
 * for the caller to read; a slug is looked up among the type's entries that have been published and
 * are not archived, through `api.entry_list` under the editor's session, so RLS decides what can be
 * found, as for an id. Null when the key names nothing. A database error is thrown with its code
 * only, never the database's message.
 */
export async function resolveEntryKey(client: SupabaseClient, tenantId: string, type: string, key: string): Promise<string | null> {
  if (isEntryId(key)) return key;
  if (key.length > MAX_SLUG_LENGTH || !SLUG.test(key)) return null;
  const { data, error } = await client
    .from('entry_list')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('type', type)
    .eq('slug', key)
    .is('archived_at', null)
    .not('first_published_at', 'is', null)
    .maybeSingle();
  if (error) throw new Error(`entry_list: ${error.code}`);
  return (data as { id: string } | null)?.id ?? null;
}
