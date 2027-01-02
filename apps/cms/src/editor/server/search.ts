import 'server-only';
import { previewMediaPath, type ContentType, type StructureNode } from '@litljomi/cms-schema';
import { titlePattern } from '@/editor/entry-list-filter';
import { editingHref, singleName, structureLabel } from '@/editor/structure';
import { aroundMatch, FILE_LIMIT, RECENT_LIMIT, SEARCH_LIMIT, type FileHit, type SearchHit } from '@/editor/search';
import type { SupabaseClient } from '@/lib/supabase/types';

// What the palette reads (the `search` route), all with the editor's own session, so RLS decides the
// rows, and every query also names the tenant. An error is thrown with its code only: the route
// answers 500, and what was searched for is in no message.

type Row = { id: string; type: string; title: string | null; status: string; slug: string | null; first_published_at: string | null; archived_at: string | null };
type FoundRow = Row & { snippet: string | null };
type MediaRef = { entry_id: string; asset_id: string; type: string; path: string };

/** The tenant asked about, and its module: `types` by name, in their order. */
export type SearchScope = { tenantId: string; tenantSlug: string; structure: StructureNode[]; types: ReadonlyMap<string, ContentType>; signal: AbortSignal };

/**
 * What was found in a title that isn't shown, cut as `api.search_entries` cuts a line of the text: at a space
 * where there is one, at most 60 characters before the match and 160 in all, with the marks of what is cut.
 */
function foundIn(title: string, q: string): string {
  const [before, match, after] = aroundMatch(title, q) ?? ['', '', title];
  const near = before.slice(-61);
  const head = before.length <= 60 ? before : near.includes(' ') ? near.slice(near.indexOf(' ') + 1) : near.slice(1);
  const tail = match + after;
  const room = 158 - head.length;
  const space = tail.lastIndexOf(' ', room);
  const end = tail.length <= room ? tail.length : space >= match.length ? space : room;
  return `${head.length < before.length ? '…' : ''}${head}${tail.slice(0, end)}${end < tail.length ? '…' : ''}`;
}

/** A single page goes by its label: what was found in its title is shown under it, as what is found in the text is, unless the label holds it too. */
function shown(structure: StructureNode[], row: FoundRow, q: string): FoundRow {
  const name = singleName(structure, row.type);
  return name === undefined || row.snippet !== null || row.title === null || aroundMatch(name, q) ? row : { ...row, snippet: foundIn(row.title, q) };
}

/** The rows as the palette lists them, with one read of their pictures when their types have one. */
async function hitsOf(client: SupabaseClient, { tenantId, tenantSlug, structure, types, signal }: SearchScope, rows: readonly (Row & { snippet?: string | null })[]): Promise<SearchHit[]> {
  const mediaPathOf = (type: string) => {
    const found = types.get(type);
    return found ? previewMediaPath(found) : null;
  };
  const pictured = rows.filter((row) => mediaPathOf(row.type) !== null).map((row) => row.id);
  const thumbs = new Map<string, string>();
  if (pictured.length > 0) {
    const refs = await client.from('draft_asset_refs').select('entry_id, asset_id, type, path').eq('tenant_id', tenantId).in('entry_id', pictured).order('asset_id').abortSignal(signal);
    for (const ref of refs.error ? [] : ((refs.data ?? []) as MediaRef[])) {
      if (!thumbs.has(ref.entry_id) && ref.path === mediaPathOf(ref.type)) thumbs.set(ref.entry_id, ref.asset_id);
    }
  }
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    typeLabel: structureLabel(structure, row.type) ?? null,
    title: singleName(structure, row.type) ?? (row.title?.trim() || null),
    status: row.status,
    href: editingHref(structure, tenantSlug, row.type, row),
    thumb: thumbs.get(row.id) ?? null,
    pictured: mediaPathOf(row.type) !== null,
    snippet: row.snippet ? choiceLabel(types.get(row.type), row.snippet) : null,
  }));
}

/**
 * The entries whose title or text holds `q` (`api.search_entries`, §4.6): those with it in the title
 * first, then the latest change; and whether there are more than SEARCH_LIMIT.
 */
export async function searchEntries(client: SupabaseClient, scope: SearchScope, q: string): Promise<{ hits: SearchHit[]; more: boolean }> {
  if (scope.types.size === 0) return { hits: [], more: false };
  const { data, error } = await client
    .rpc('search_entries', { p_tenant_id: scope.tenantId, p_types: [...scope.types.keys()], p_query: q, p_limit: SEARCH_LIMIT + 1 })
    .abortSignal(scope.signal);
  if (error) throw new Error(`search_entries: ${error.code}`);
  const rows = (data ?? []) as FoundRow[];
  return { hits: await hitsOf(client, scope, rows.slice(0, SEARCH_LIMIT).map((row) => shown(scope.structure, row, q))), more: rows.length > SEARCH_LIMIT };
}

/** The files the library's own search finds (file name, alt text, caption and credit), newest first, and whether there are more than FILE_LIMIT. */
export async function searchFiles(client: SupabaseClient, { tenantId, tenantSlug, signal }: SearchScope, q: string): Promise<{ files: FileHit[]; moreFiles: boolean }> {
  const { data, error } = await client
    .from('asset_list')
    .select('id, filename:name, kind')
    .eq('tenant_id', tenantId)
    .is('archived_at', null)
    .ilike('search_text', titlePattern(q))
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(FILE_LIMIT + 1)
    .abortSignal(signal);
  if (error) throw new Error(`asset_list: ${error.code}`);
  const rows = (data ?? []) as Pick<FileHit, 'id' | 'filename' | 'kind'>[];
  const library = `/t/${encodeURIComponent(tenantSlug)}/assets`;
  return {
    files: rows.slice(0, FILE_LIMIT).map(({ id, filename, kind }) => ({ id, filename, kind, href: `${library}?file=${id}` })),
    moreFiles: rows.length > FILE_LIMIT,
  };
}

/** The entries this user was the last to save, latest first. One that a colleague has saved since is not among them. */
export async function recentEntries(client: SupabaseClient, scope: SearchScope, userId: string): Promise<SearchHit[]> {
  if (scope.types.size === 0) return [];
  const { data, error } = await client
    .from('entry_list')
    .select('id, type, title, status, slug, first_published_at, archived_at')
    .eq('tenant_id', scope.tenantId)
    .eq('updated_by', userId)
    .is('archived_at', null)
    .in('type', [...scope.types.keys()])
    .order('updated_at', { ascending: false })
    .order('id', { ascending: true })
    .limit(RECENT_LIMIT)
    .abortSignal(scope.signal);
  if (error) throw new Error(`entry_list: ${error.code}`);
  return hitsOf(client, scope, (data ?? []) as Row[]);
}

type Field = { kind?: string; options?: readonly { value: string; label: string }[]; of?: Field; fields?: Record<string, Field> };

/**
 * A line of an entry's text as an editor knows it. A select is stored by its value („honnun“), which is
 * what the text holds; where the line is exactly such a value of the type, its label („Hönnun“) is shown.
 * Two selects that name one value differently leave the line as it is: which of them it was isn't known.
 */
function choiceLabel(type: ContentType | undefined, line: string): string {
  const labels = new Set<string>();
  const visit = (field: Field) => {
    if (field.kind === 'select') for (const option of field.options ?? []) if (option.value === line) labels.add(option.label);
    if (field.of) visit(field.of);
    Object.values(field.fields ?? {}).forEach(visit);
  };
  Object.values((type?.fields ?? {}) as Record<string, Field>).forEach(visit);
  return labels.size === 1 ? [...labels][0]! : line;
}
