import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';

/** An entry's status as `api.entry_list` derives it (§4.3). */
export type EntryStatus = 'draft' | 'published' | 'changed' | 'archived';

/** One entry a reference field may point to, as the picker shows it. */
export type ReferenceOption = {
  id: string;
  type: string;
  title: string | null;
  status: EntryStatus;
  /** What tells it from another of the same title. */
  slug: string | null;
  /** Its type's short fact (`preview.detail`), and the file of its list picture (`preview.media`). */
  detail: string | null;
  media: string | null;
};

export type ReferenceOptions = { options: ReferenceOption[]; truncated: boolean };

/** The picker lists at most this many entries, like the entry list (MAX_ROWS). */
export const MAX_REFERENCE_OPTIONS = 200;

/**
 * The entries of the given types in one tenant that a reference may point to (spec §5.2), read
 * from `api.entry_list` with the editor's own session (§4.5): RLS returns only rows of tenants the
 * caller is a member of, so another tenant's id, or a caller with no membership, lists nothing.
 * Archived entries are left out (they can never be published, so a reference to one could never
 * be published either). Ordered by title; `truncated` when there are more than the limit.
 * A database error is thrown with its code only, never read as "no entries". The pictures are read
 * beside them as the entry list reads its own (`api.draft_asset_refs`, under the same session), for
 * the types `mediaPathOf` knows a path for; without them the entries are listed all the same.
 */
export async function listReferenceOptions(client: SupabaseClient, tenantId: string, types: readonly string[], mediaPathOf: (type: string) => string | null = () => null): Promise<ReferenceOptions> {
  const pictured = types.filter((type) => mediaPathOf(type) !== null);
  const media =
    pictured.length === 0
      ? Promise.resolve({ data: [] })
      : client
          .from('draft_asset_refs')
          .select('entry_id, asset_id, type, path')
          .eq('tenant_id', tenantId)
          .in('type', pictured)
          .in('path', [...new Set(pictured.map((type) => mediaPathOf(type)!))])
          .limit(1000);
  const entries = client
    .from('entry_list')
    .select('id, type, title, status, slug, preview_detail')
    .eq('tenant_id', tenantId)
    .in('type', [...types])
    .is('archived_at', null)
    .order('title', { ascending: true, nullsFirst: false })
    .order('id', { ascending: true })
    .limit(MAX_REFERENCE_OPTIONS + 1);
  const [{ data, error }, { data: refs }] = await Promise.all([entries, media]);
  if (error) throw new Error(`entry_list: ${error.code}`);
  const fileOf = new Map<string, string>();
  for (const ref of (refs ?? []) as { entry_id: string; asset_id: string; type: string; path: string }[]) if (ref.path === mediaPathOf(ref.type)) fileOf.set(ref.entry_id, ref.asset_id);
  const rows = (data ?? []) as (Omit<ReferenceOption, 'detail' | 'media'> & { preview_detail: string | null })[];
  const options = rows.slice(0, MAX_REFERENCE_OPTIONS).map(({ preview_detail, ...row }) => ({ ...row, detail: preview_detail, media: fileOf.get(row.id) ?? null }));
  return { options, truncated: rows.length > MAX_REFERENCE_OPTIONS };
}
