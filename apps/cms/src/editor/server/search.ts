import 'server-only';
import type { StructureNode } from '@litljomi/cms-schema';
import { titlePattern } from '@/editor/entry-list-filter';
import { editingHref, structureLabel } from '@/editor/structure';
import { SEARCH_LIMIT, type SearchHit } from '@/editor/search';
import type { SupabaseClient } from '@/lib/supabase/types';

type Row = { id: string; type: string; title: string | null; status: string; slug: string | null; first_published_at: string | null; archived_at: string | null };
type MediaRef = { entry_id: string; asset_id: string; type: string; path: string };

/**
 * The palette's search (the `search` route): one read of `api.entry_list` (a title search, as each
 * list's own, `titlePattern`), and one of the hits' pictures when their types have one. Errors throw
 * to the route, which answers 500 without their text.
 */
export async function searchEntries(
  client: SupabaseClient,
  { tenantId, tenantSlug, structure, types, mediaPathOf, q, signal }: { tenantId: string; tenantSlug: string; structure: StructureNode[]; types: string[]; mediaPathOf: (type: string) => string | null; q: string; signal?: AbortSignal },
): Promise<SearchHit[]> {
  if (types.length === 0) return [];
  let query = client
    .from('entry_list')
    .select('id, type, title, status, slug, first_published_at, archived_at')
    .eq('tenant_id', tenantId)
    .is('archived_at', null)
    .in('type', types)
    .ilike('title', titlePattern(q))
    .order('updated_at', { ascending: false })
    .limit(SEARCH_LIMIT);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw new Error(`entry_list: ${error.code}`);
  const rows = (data ?? []) as Row[];
  const pictured = rows.filter((row) => mediaPathOf(row.type) !== null).map((row) => row.id);
  const thumbs = new Map<string, string>();
  if (pictured.length > 0) {
    const refs = await client.from('draft_asset_refs').select('entry_id, asset_id, type, path').eq('tenant_id', tenantId).in('entry_id', pictured).order('asset_id');
    for (const ref of refs.error ? [] : ((refs.data ?? []) as MediaRef[])) {
      if (!thumbs.has(ref.entry_id) && ref.path === mediaPathOf(ref.type)) thumbs.set(ref.entry_id, ref.asset_id);
    }
  }
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    typeLabel: structureLabel(structure, row.type) ?? null,
    title: row.title,
    status: row.status,
    href: editingHref(structure, tenantSlug, row.type, row),
    thumb: thumbs.get(row.id) ?? null,
    pictured: mediaPathOf(row.type) !== null,
  }));
}
