import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { titlePattern } from '../entry-list-filter';
import { hasFacet } from '../form/lists/reference-cards';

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

/** Entries per page of the picker, as in a list (LIST_PAGE_SIZE). Up to so many, the browser searches them itself. */
export const MAX_REFERENCE_OPTIONS = 200;
/** The most pages at once: a page holds every entry up to it, and PostgREST returns at most 1,000 rows (config.toml). */
export const MAX_REFERENCE_PAGE = 5;
/** The most rows PostgREST returns (config.toml). */
const MAX_ROWS = 1000;
/** How many ids one address names when pictures are read by them: 200 come close to the 8 kB a proxy may take. */
const PICTURES_AT_ONCE = 100;
/** The most entries asked for by id at once. */
export const MAX_REFERENCE_IDS = 50;

/**
 * What the picker asks for when there are more entries than it was given: those whose title, fact or
 * address hold every word of `q`, whose fact names `facet`, up to page `page`; or the entries `ids`.
 */
export type ReferenceQuery = { q?: string; facet?: string; page?: number } | { ids: readonly string[] };

type Picture = { entry_id: string; asset_id: string; type: string; path: string };

/**
 * The entries of the given types in one tenant that a reference may point to (spec §5.2), read
 * from `api.entry_list` with the editor's own session (§4.5): RLS returns only rows of tenants the
 * caller is a member of, so another tenant's id, or a caller with no membership, lists nothing.
 * Archived entries are left out (they can never be published, so a reference to one could never
 * be published either). By title, in Icelandic order; `truncated` when there are more than were
 * asked for. A query narrows them by the words api.entry_list shows of an entry (`search_text`,
 * `preview_detail`), nothing of its document.
 * A database error is thrown with its code only, never read as "no entries". The pictures
 * (`api.draft_asset_refs`, under the same session, for the types `mediaPathOf` knows a path for) are read
 * beside the first page and beside entries asked for by id. For a searched, narrowed or later page, and
 * where the types have more pictures than one read gives, they are read after it, by the ids it found.
 * Without them the entries are listed all the same.
 */
export async function listReferenceOptions(client: SupabaseClient, tenantId: string, types: readonly string[], mediaPathOf: (type: string) => string | null = () => null, ask: ReferenceQuery = {}): Promise<ReferenceOptions> {
  const ids = 'ids' in ask ? ask.ids : null;
  const { q = '', facet = '', page = 1 } = 'ids' in ask ? {} : ask;
  const pictured = types.filter((type) => mediaPathOf(type) !== null);
  const readPictures = async (of: readonly string[] | null): Promise<Picture[]> => {
    const pictures = client
      .from('draft_asset_refs')
      .select('entry_id, asset_id, type, path')
      .eq('tenant_id', tenantId)
      .in('type', pictured)
      .in('path', [...new Set(pictured.map((type) => mediaPathOf(type)!))]);
    const { data } = await (of === null ? pictures : pictures.in('entry_id', [...of])).limit(MAX_ROWS);
    return (data ?? []) as Picture[];
  };
  const asked = q !== '' || facet !== '' || page > 1;
  const beside = pictured.length === 0 || asked ? null : readPictures(ids);
  const listed = client.from('entry_list').select('id, type, title, status, slug, preview_detail').eq('tenant_id', tenantId).in('type', [...types]).is('archived_at', null);
  let narrowed = ids === null ? listed : listed.in('id', [...ids]);
  for (const word of q.split(/\s+/).filter(Boolean)) narrowed = narrowed.ilike('search_text', titlePattern(word));
  if (facet !== '') narrowed = narrowed.ilike('preview_detail', titlePattern(facet));
  const size = page * MAX_REFERENCE_OPTIONS;
  const entries = narrowed
    .order('title_order', { ascending: true, nullsFirst: false })
    .order('id', { ascending: true })
    .limit(size + 1);
  const [{ data, error }, first] = await Promise.all([entries, beside]);
  if (error) throw new Error(`entry_list: ${error.code}`);
  const rows = (data ?? []) as (Omit<ReferenceOption, 'detail' | 'media'> & { preview_detail: string | null })[];
  const listedOptions = rows.slice(0, size).map(({ preview_detail, ...row }): ReferenceOption => ({ ...row, detail: preview_detail, media: null }));
  // The database finds the facet anywhere in the fact; it is a whole label of it.
  const options = facet === '' ? listedOptions : listedOptions.filter((option) => hasFacet(option, facet));
  let refs = first ?? [];
  if (pictured.length > 0 && (asked || refs.length >= MAX_ROWS)) {
    const found = options.map((option) => option.id);
    const parts = Array.from({ length: Math.ceil(found.length / PICTURES_AT_ONCE) }, (_, i) => found.slice(i * PICTURES_AT_ONCE, (i + 1) * PICTURES_AT_ONCE));
    refs = (await Promise.all(parts.map(readPictures))).flat();
  }
  const fileOf = new Map<string, string>();
  for (const ref of refs) if (ref.path === mediaPathOf(ref.type)) fileOf.set(ref.entry_id, ref.asset_id);
  return {
    options: options.map((option) => ({ ...option, media: fileOf.get(option.id) ?? null })),
    // The last page fills PostgREST's own limit, which leaves no row to tell that there are more.
    truncated: rows.length > size || (page >= MAX_REFERENCE_PAGE && rows.length >= size),
  };
}
