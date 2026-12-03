import 'server-only';
import { isEntryId } from '@/editor/entry-url';
import type { SupabaseClient } from '@/lib/supabase/types';

// The database's own rule for a slug (cms.entries: the check and entries_slug_length).
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 200;

/**
 * The id of the entry an editor URL's key names (editor/entry-url.ts). An id is returned as it is,
 * for the caller to read; a slug is looked up among the type's entries that have been published and
 * are not in the trash, through `api.entry_list` under the editor's session, so RLS decides what can
 * be found, as for an id. When none holds it, an old link may name an entry since moved to the trash
 * (H2): the one most recently trashed with that slug, whose page then offers to restore it. Null
 * when the key names nothing. A database error is thrown with its code only, never the database's
 * message.
 */
export async function resolveEntryKey(client: SupabaseClient, tenantId: string, type: string, key: string): Promise<string | null> {
  if (isEntryId(key)) return key;
  if (key.length > MAX_SLUG_LENGTH || !SLUG.test(key)) return null;
  const published = () => client.from('entry_list').select('id').eq('tenant_id', tenantId).eq('type', type).eq('slug', key).not('first_published_at', 'is', null);
  const live = await published().is('archived_at', null).maybeSingle();
  if (live.error) throw new Error(`entry_list: ${live.error.code}`);
  if (live.data) return (live.data as { id: string }).id;
  const trashed = await published().not('archived_at', 'is', null).order('archived_at', { ascending: false }).limit(1).maybeSingle();
  if (trashed.error) throw new Error(`entry_list: ${trashed.error.code}`);
  return (trashed.data as { id: string } | null)?.id ?? null;
}
