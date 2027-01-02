import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isSvgMime, isSvgPath, MEDIA_PRIVATE_BUCKET, PREVIEW_SECONDS, previewUrl } from '../upload';
import { entryName } from '../entry-name';
import { entryHref } from '../entry-url';
import type { AssetFile, AssetUse } from '../media/AssetDetail';
import { ofKind, type PickKind } from '../media/file-kind';
import { applyLibraryFilter, LIBRARY_PAGE_SIZE, libraryRange, orderLibrary, type LibraryFilter, type LibraryQuery, type LibraryState } from '../media/library-filter';
import { formatUploadDate } from '../media/library-format';
import { readFilePublication } from '../media/publication-reads';
import { usagePill, type PublicationRow } from '../media/publication-state';
import type { Read, StatusSummary } from '../overview';
import { loadPublishProof } from './tenant-overview';

// The media library's reads (docs-1.0:docs/plans/media-library.md sections 4 and 6.1, slice L4), with the
// editor's own session: api.asset_summary, api.asset_list and api.asset_usage are security_invoker
// or check the membership, so RLS decides what any of them returns, and every query also names the
// tenant of the URL. Thumbnails are signed in one call per page. A database error is thrown with
// its code only, never read as "nothing", and the page answers with the app's error page.

export type LibrarySummary = { files: number; bytes: number; unused: number };

/** The tenant's head line (`api.asset_summary`): its files, their total size and how many are unused. */
export async function loadLibrarySummary(client: SupabaseClient, tenantId: string): Promise<LibrarySummary> {
  const { data, error } = await client.rpc('asset_summary', { p_tenant_id: tenantId });
  if (error) throw new Error(`asset_summary: ${error.code}`);
  const summary = data as { files?: number; bytes?: number; unused?: number } | null;
  return { files: Number(summary?.files ?? 0), bytes: Number(summary?.bytes ?? 0), unused: Number(summary?.unused ?? 0) };
}

type KindHead = { eq(column: string, value: string): KindHead; neq(column: string, value: string): KindHead };
type CountQuery = LibraryQuery<CountQuery> & PromiseLike<{ count: number | null; error: { code: string } | null }>;

/**
 * How many files each filter lists under the search (`null`: every file), as head counts on
 * `api.asset_list` through `applyLibraryFilter`, so a count means exactly what its filter shows.
 * `kind` narrows them to what a place takes (the picker). A count that could not be read is null: its
 * tab then shows none. The library's tabs and the picker's use it; so will the dashboard's nudge.
 */
export async function countLibraryFiles(
  client: SupabaseClient,
  tenantId: string,
  q: string,
  filters: readonly (LibraryFilter | null)[],
  kind?: PickKind,
): Promise<(number | null)[]> {
  return Promise.all(
    filters.map(async (filter) => {
      const head = client.from('asset_list').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId);
      const base = (kind ? (ofKind(head as unknown as KindHead, kind) as unknown) : (head as unknown)) as CountQuery;
      const { count, error } = await applyLibraryFilter(base, { q, filter });
      return error || typeof count !== 'number' ? null : count;
    }),
  );
}

/** The picker's tabs besides „Allar“: files nothing uses, and images without alt text. */
export type PickerFilter = Extract<LibraryFilter, 'unused' | 'missing-alt'>;

export type ListedFile = {
  id: string;
  filename: string;
  mime: string;
  kind: 'image' | 'document';
  width: number | null;
  height: number | null;
  bytes: number;
  created_at: string;
  default_alt: string | null;
  thumb_path: string | null;
};

// The name an editor sees: the one a file was given, else its own (`asset_list.name`).
const LIST_COLUMNS = 'id, filename:name, mime, kind, width, height, bytes, created_at, default_alt, thumb_path';

/** A file as the picker lists it: with its own caption, which an image put into a text starts from (MD-06). */
export type PickerListedFile = ListedFile & { caption: string | null };

/**
 * The files as the editor is shown them: an SVG has no thumbnail, so its `thumb_path` is its original's, which
 * the reader took as it was registered (§5.6). The rest are as they came, and no SVG among them costs no read.
 */
async function withDrawings<F extends ListedFile>(client: SupabaseClient, tenantId: string, files: F[]): Promise<F[]> {
  const ids = [...new Set(files.filter((f) => isSvgMime(f.mime)).map((f) => f.id))];
  if (ids.length === 0) return files;
  const paths = new Map<string, string>();
  for (let i = 0; i < ids.length; i += USAGE_CHUNK) {
    const { data, error } = await client.from('asset_list').select('id, original_path').eq('tenant_id', tenantId).in('id', ids.slice(i, i + USAGE_CHUNK));
    if (error) throw new Error(`asset_list: ${error.code}`);
    for (const row of (data ?? []) as { id: string; original_path: string }[]) paths.set(row.id, row.original_path);
  }
  return files.map((f) => (isSvgMime(f.mime) && paths.has(f.id) ? { ...f, thumb_path: paths.get(f.id)! } : f));
}

/**
 * The files the state lists, every page up to its own (`libraryRange`), and whether there are more.
 * `thumbUrls` holds a signed URL for each listed thumbnail that could be signed; a file without one
 * asks for it from the browser.
 */
export async function loadLibraryFiles(
  client: SupabaseClient,
  tenantId: string,
  state: LibraryState,
): Promise<{ files: ListedFile[]; hasMore: boolean; thumbUrls: Map<string, string> }> {
  const { from, to } = libraryRange(state.page);
  const query = applyLibraryFilter(client.from('asset_list').select(LIST_COLUMNS).eq('tenant_id', tenantId), state);
  const { data, error } = await orderLibrary(query, state.sort).range(from, to);
  if (error) throw new Error(`asset_list: ${error.code}`);
  const rows = (data ?? []) as ListedFile[];
  const files = await withDrawings(client, tenantId, rows.slice(0, state.page * LIBRARY_PAGE_SIZE));
  return { files, hasMore: rows.length > files.length, thumbUrls: await signThumbnails(client, files) };
}

type UseRow = ListedFile & { entry_id: string; type: string; title: string | null };

/**
 * The files the state lists under the entries that use them (MD-05, `api.asset_use_list`): a row per
 * entry and file, the entry changed last first, every page up to the state's. An entry whose files
 * go on past what was read waits for the next page, so that none is shown with some of its files
 * missing; one with a page's worth read already is shown as far as it was read, without a count, so
 * that every page shows more than the one before.
 */
export async function loadLibraryByEntry(
  client: SupabaseClient,
  tenantId: string,
  state: LibraryState,
): Promise<{ entries: { entryId: string; type: string; title: string | null; whole: boolean; files: ListedFile[] }[]; hasMore: boolean; thumbUrls: Map<string, string> }> {
  const { from, to } = libraryRange(state.page);
  const query = applyLibraryFilter(client.from('asset_use_list').select(`${LIST_COLUMNS}, entry_id, type, title`).eq('tenant_id', tenantId), state);
  const { data, error } = await query
    .order('entry_updated_at', { ascending: false, nullsFirst: false })
    .order('entry_id', { ascending: true })
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to);
  if (error) throw new Error(`asset_use_list: ${error.code}`);
  const read = (data ?? []) as UseRow[];
  const rows = await withDrawings(client, tenantId, read.slice(0, state.page * LIBRARY_PAGE_SIZE));
  const next = read[rows.length]?.entry_id;
  const byEntry = new Map<string, UseRow[]>();
  for (const row of rows) byEntry.set(row.entry_id, [...(byEntry.get(row.entry_id) ?? []), row]);
  if (next !== undefined && (byEntry.get(next)?.length ?? 0) < LIBRARY_PAGE_SIZE) byEntry.delete(next);
  const entries = [...byEntry].map(([entryId, files]) => ({ entryId, type: files[0]!.type, title: files[0]!.title, whole: entryId !== next, files }));
  return { entries, hasMore: read.length > rows.length, thumbUrls: await signThumbnails(client, entries.flatMap((e) => e.files)) };
}

/**
 * The images the library picker lists (docs-1.0:docs/plans/media-library.md section 6.3, slice L6): the
 * tenant's images in the library, newest first, narrowed by the search and the picker's tab
 * (`filter`), every page up to `page`, and whether there are more; thumbnails signed as for the
 * library page.
 */
export async function loadPickerFiles(
  client: SupabaseClient,
  tenantId: string,
  q: string,
  page: number,
  kind: PickKind = 'image',
  filter: PickerFilter | null = null,
): Promise<{ files: PickerListedFile[]; hasMore: boolean; thumbUrls: Map<string, string> }> {
  const { from, to } = libraryRange(page);
  const all = client.from('asset_list').select(`${LIST_COLUMNS}, caption`).eq('tenant_id', tenantId);
  const query = applyLibraryFilter(ofKind(all as unknown as KindHead, kind) as unknown as typeof all, { q, filter });
  const { data, error } = await orderLibrary(query, 'newest').range(from, to);
  if (error) throw new Error(`asset_list: ${error.code}`);
  const rows = (data ?? []) as PickerListedFile[];
  const files = await withDrawings(client, tenantId, rows.slice(0, page * LIBRARY_PAGE_SIZE));
  return { files, hasMore: rows.length > files.length, thumbUrls: await signThumbnails(client, files) };
}

/** One call signs every listed thumbnail, valid 600 seconds like every editor preview (§5.6). */
const signThumbnails = (client: SupabaseClient, files: readonly ListedFile[]): Promise<Map<string, string>> =>
  signPaths(client, [...new Set(files.flatMap((f) => (f.thumb_path === null ? [] : [f.thumb_path])))]);

/**
 * Signed URLs of objects in `media-private`, by path, from one call to Storage with the editor's
 * session (Storage RLS), valid 600 seconds like every editor preview (§5.6). A path that cannot be
 * signed is absent, and so is every path when the call fails: no error leaves here.
 */
export async function signPaths(client: SupabaseClient, paths: readonly string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (paths.length === 0) return urls;
  const bucket = client.storage.from(MEDIA_PRIVATE_BUCKET);
  // An SVG's address says that it is to be saved, as `previewUrl`'s does: an `<img>` shows it, and nothing opens it.
  const drawings = paths.filter(isSvgPath);
  const others = paths.filter((path) => !isSvgPath(path));
  const answers = await Promise.all([
    ...(others.length > 0 ? [bucket.createSignedUrls(others, PREVIEW_SECONDS)] : []),
    ...(drawings.length > 0 ? [bucket.createSignedUrls(drawings, PREVIEW_SECONDS, { download: true })] : []),
  ]);
  // A thumbnail that cannot be signed is asked for again from the browser, which signs or remakes it.
  for (const { data, error } of answers) {
    if (error || !data) continue;
    for (const signed of data) if (signed.path && signed.signedUrl && !signed.error) urls.set(signed.path, signed.signedUrl);
  }
  return urls;
}

/** The asset_usage queries name at most this many files each, so the URL stays short. */
const USAGE_CHUNK = 60;

/**
 * Signed thumbnails of files in the trash (H2), by file id, for the trash's page: `api.asset_list`
 * lists trashed files too, under RLS, and every query names the tenant. A file without a thumbnail,
 * or one that cannot be signed, is absent: its row asks for it from the browser, as the library does.
 */
export async function loadTrashThumbnails(client: SupabaseClient, tenantId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const rows: ListedFile[] = [];
  for (let i = 0; i < ids.length; i += USAGE_CHUNK) {
    const { data, error } = await client.from('asset_list').select(LIST_COLUMNS).eq('tenant_id', tenantId).in('id', ids.slice(i, i + USAGE_CHUNK));
    if (error) throw new Error(`asset_list: ${error.code}`);
    rows.push(...((data ?? []) as ListedFile[]));
  }
  const shown = await withDrawings(client, tenantId, rows);
  const signed = await signThumbnails(client, shown);
  const urls = new Map<string, string>();
  for (const row of shown) {
    const url = row.thumb_path === null ? undefined : signed.get(row.thumb_path);
    if (url) urls.set(row.id, url);
  }
  return urls;
}

/** How many entries use each of the files (`api.asset_usage`), for the list view's column. */
export async function loadUsageCounts(client: SupabaseClient, tenantId: string, ids: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>(ids.map((id) => [id, 0]));
  const chunks = [];
  for (let i = 0; i < ids.length; i += USAGE_CHUNK) chunks.push(ids.slice(i, i + USAGE_CHUNK));
  const answers = await Promise.all(chunks.map((chunk) => client.from('asset_usage').select('asset_id').eq('tenant_id', tenantId).in('asset_id', chunk)));
  for (const { data, error } of answers) {
    if (error) throw new Error(`asset_usage: ${error.code}`);
    for (const row of (data ?? []) as { asset_id: string }[]) counts.set(row.asset_id, (counts.get(row.asset_id) ?? 0) + 1);
  }
  return counts;
}

export type UsageRow = { entry_id: string; type: string; title: string | null; in_draft: boolean; in_published: boolean };

/**
 * A usage row as the panel shows it: a link to the entry, by its name, whether its published
 * revision uses the file, and the pill: "Á vefnum" only for a publish proven live (§7.4, `proof`), „Á
 * leiðinni“ while a change of the file's (`file`, its row of `api.asset_publication`) is on its way.
 */
export const assetUse = (
  row: UsageRow,
  tenantSlug: string,
  proof: Read<StatusSummary>,
  file?: PublicationRow,
): AssetUse => ({
  entryId: row.entry_id,
  href: entryHref(tenantSlug, row.type, { id: row.entry_id }),
  ...entryName(tenantSlug, row.type, row.title),
  live: row.in_published,
  draft: row.in_draft,
  state: usagePill(row, file, proof),
});

type FileRow = ListedFile & { own_name: string; pages: number | null; has_text: boolean | null; focal_x: number | null; focal_y: number | null; caption: string | null; credit: string | null; width: number; height: number };

/**
 * One file's details for the panel, if it is in the tenant and not taken out of the library:
 * the file, a signed URL of its thumbnail (null when it has none or it cannot be signed: the panel
 * then asks for its preview), and the entries that use it, by title. Also its row of
 * `api.asset_publication` (stage 6; undefined when it could not be read), read **before** the file:
 * its details version is where the panel's undo chain starts, so the values the panel shows are of
 * that version or a later one, never an earlier one (undo-chain.ts says why that is enough).
 */
export async function loadLibraryFile(
  client: SupabaseClient,
  tenantId: string,
  id: string,
): Promise<{ file: AssetFile; url: string | null; usage: UsageRow[]; proof: Read<StatusSummary>; publication: PublicationRow | undefined } | null> {
  const publication = await readFilePublication(client, tenantId, id).then(
    (rows) => rows[0],
    () => undefined,
  );
  const [file, usage, proof] = await Promise.all([
    client
      .from('asset_list')
      .select(`${LIST_COLUMNS}, own_name:filename, pages, has_text, focal_x, focal_y, caption, credit`)
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .is('archived_at', null)
      .maybeSingle(),
    client.from('asset_usage').select('entry_id, type, title, in_draft, in_published').eq('asset_id', id).eq('tenant_id', tenantId).order('title').order('entry_id'),
    // The same proof the overview uses; a failed read is a result, never an error page (§7.4).
    loadPublishProof(client, tenantId),
  ]);
  if (file.error) throw new Error(`asset_list: ${file.error.code}`);
  if (usage.error) throw new Error(`asset_usage: ${usage.error.code}`);
  if (!file.data) return null;
  const row = (await withDrawings(client, tenantId, [file.data as FileRow]))[0]!;
  const url = row.thumb_path === null ? null : await previewUrl(client, row.thumb_path);
  return {
    file: {
      id: row.id,
      filename: row.filename,
      ownName: row.own_name,
      pages: row.pages,
      hasText: row.has_text,
      mime: row.mime,
      width: row.width,
      height: row.height,
      bytes: row.bytes,
      createdAt: row.created_at,
      uploaded: formatUploadDate(row.created_at),
      focal: row.focal_x !== null && row.focal_y !== null ? { x: row.focal_x, y: row.focal_y } : null,
      defaultAlt: row.default_alt,
      caption: row.caption,
      credit: row.credit,
    },
    url,
    usage: (usage.data ?? []) as UsageRow[],
    proof,
    publication,
  };
}
