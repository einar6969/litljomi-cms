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

// Content type names (packages/schema: lower-case kebab), as the read routes check them.
const TYPE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const MAX_TYPE_LENGTH = 100;
/** More tenants than anyone is a member of; a fuller answer is not trusted (the caller asks again, by tenant). */
const EARLY_LIMIT = 20;

export type LiveSlugRow = { id: string; tenant_id: string };

/**
 * The live, published entries of a type that hold a slug, in every tenant the editor is a member
 * of: the slug lookup of `resolveEntryKey`, asked before the tenant is known so it can run beside
 * the tenant lookup. RLS alone decides the rows, as for an id read early; the caller keeps only the
 * row of the tenant the URL names, once `api.my_tenants` has resolved it, and looks at nothing of
 * another. Null when the key or the type name is not of a form worth asking for, or when the answer
 * may be cut short; the caller then asks by tenant, as before. A database error is thrown with its
 * code only.
 */
export async function findLiveBySlug(client: SupabaseClient, type: string, key: string): Promise<LiveSlugRow[] | null> {
  if (isEntryId(key) || key.length > MAX_SLUG_LENGTH || !SLUG.test(key)) return null;
  if (type.length > MAX_TYPE_LENGTH || !TYPE.test(type)) return null;
  const { data, error } = await client
    .from('entry_list')
    .select('id, tenant_id')
    .eq('type', type)
    .eq('slug', key)
    .not('first_published_at', 'is', null)
    .is('archived_at', null)
    .limit(EARLY_LIMIT);
  if (error) throw new Error(`entry_list: ${error.code}`);
  const rows = (data ?? []) as LiveSlugRow[];
  return rows.length < EARLY_LIMIT ? rows : null;
}
