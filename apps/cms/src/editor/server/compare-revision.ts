import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { entryName } from '../entry-name';
import { sameValue } from '../form/conflict';
import { differs, isEmpty, refsOf, type Compared, type Data, type EntryState, type FileState } from '../form/version-refs';
import { signAssetPreviews, type AssetRow } from './asset-previews';
import { loadEntryContext, type EntryContext } from './entry-context';
import { readEntryDetail } from './entry-detail';
import { readRevision } from './restore-revision';
import { toSaveable } from './update-draft-schema';

/** `cannot`: the version can't be brought to the type's current schema, so it can be neither compared nor restored. */
export type CompareRevisionResult = ({ ok: true } & Compared) | { ok: false; code: 'cannot' | 'auth' | 'invalid' | 'error' };

/**
 * What a restore of a published revision would do (decision 111.2): the revision, the entry's newest
 * published version and its draft, each brought to the type's current schema by the function every save
 * goes through (`toSaveable`), so what is compared is what a restore saves; the draft version and the
 * schema version it was made at, which the restore sends back; and what became of the files and entries
 * the three name. Everything is read with the editor's own session (RLS) and held to the entry and its
 * tenant. Only ids come from the caller, no account is named in the answer, and nothing is saved.
 *
 * A revision that isn't this entry's is the generic `error`, as in `restoreRevision`. So is a draft or a
 * newest version that can't itself be brought to the current schema: the comparison would have to pass
 * it off as empty or as equal, and what a restore takes from the draft couldn't be said. `cannot` would
 * be untrue there, since it speaks of the version opened. A database error is thrown.
 */
export async function compareRevision(client: SupabaseClient, entryId: string, revisionId: string): Promise<CompareRevisionResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context) return { ok: false, code: 'error' };
  const { type } = context;
  const [revision, draftRead, newest] = await Promise.all([
    readRevision(client, context, revisionId),
    readEntryDetail(client, context.entryId, context.tenantId),
    readNewest(client, context),
  ]);
  if (draftRead.error) throw new Error(`entry_detail_by_id: ${draftRead.error.code}`);
  const newestRevision = newest === null || newest.id === revisionId ? revision : await readRevision(client, context, newest.id);
  if (!revision || !draftRead.data || !newest || !newestRevision) return { ok: false, code: 'error' };

  const version = toSaveable(type, revision.data, revision.schema_version);
  if (!version.ok) return { ok: false, code: 'cannot' };
  const published = toSaveable(type, newestRevision.data, newestRevision.schema_version);
  const draft = toSaveable(type, draftRead.data.data, draftRead.data.schema_version);
  if (!published.ok || !draft.ok) {
    // It stays so until someone looks at it, so it is told where the operator reads.
    console.error('[cms] a comparison could not be made: stored content does not fit the current schema', { entryId, draft: draft.ok, published: published.ok });
    return { ok: false, code: 'error' };
  }

  const { files, entries } = await readNamed(client, context, version.data, [published.data, draft.data]);
  return {
    ok: true,
    draftVersion: draftRead.data.draft_version,
    schemaVersion: type.version,
    dropsFields: revision.schema_version < type.version && drops(revision.data, version.data, type.fields),
    version: version.data,
    newest: { revisionId: newest.id, published: newest.is_published, data: published.data },
    draft: draft.data,
    files,
    entries,
  };
}

/**
 * What became of the files and entries that something earlier and the documents beside it name. Only a
 * field in which it differs from one of them is shown, so only such a field's pictures are signed.
 */
export async function readNamed(client: SupabaseClient, { tenantId, tenantSlug, type }: EntryContext, version: Data, beside: readonly Data[]): Promise<Pick<Compared, 'files' | 'entries'>> {
  const sides = [version, ...beside];
  const refs = refsOf(sides);
  const shown = Object.keys(type.fields).filter((key) => beside.some((other) => differs(version[key], other[key])));
  const pictures = new Set(refsOf(sides.map((side) => shown.map((key) => side[key]))).images.map((i) => i.id));
  const [files, entries] = await Promise.all([
    readFiles(client, tenantId, unique([...refs.images.map((i) => i.id), ...refs.documents]), pictures),
    readEntries(client, tenantId, tenantSlug, unique(refs.entries)),
  ]);
  return { files, entries };
}

const unique = (ids: readonly string[]): string[] => [...new Set(ids)];

/** Whether something the version holds has no place in the type now. A value a transform moved to another field comes along. */
export function drops(stored: unknown, saved: Data, fields: Record<string, unknown>): boolean {
  if (typeof stored !== 'object' || stored === null) return false;
  return Object.entries(stored).some(([key, value]) => !Object.hasOwn(fields, key) && !isEmpty(value) && !Object.values(saved).some((kept) => sameValue(kept, value)));
}

/** The entry's newest published version: the one its publish pointer names, else the last one committed. */
async function readNewest(client: SupabaseClient, { entryId, tenantId }: EntryContext): Promise<{ id: string; is_published: boolean } | null> {
  const { data, error } = await client
    .from('revision_list')
    .select('id, is_published')
    .eq('entry_id', entryId)
    .eq('tenant_id', tenantId)
    .order('is_published', { ascending: false })
    .order('committed_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`revision_list: ${error.code}`);
  return data as { id: string; is_published: boolean } | null;
}

/** A read names at most this many ids, so its address stays short. */
const IDS_AT_ONCE = 50;

/** The tenant's rows of a view among `ids`, every one of them or an error: a file is said to be gone by its row's absence. */
async function readRows<T extends { id: string }>(client: SupabaseClient, view: string, columns: string, tenantId: string, ids: readonly string[]): Promise<Map<string, T>> {
  const reads = [];
  for (let i = 0; i < ids.length; i += IDS_AT_ONCE) reads.push(client.from(view).select(columns).eq('tenant_id', tenantId).in('id', ids.slice(i, i + IDS_AT_ONCE)));
  const rows = new Map<string, T>();
  for (const { data, error } of await Promise.all(reads)) {
    if (error || !data) throw new Error(`${view}: ${error?.code ?? 'no answer'}`);
    for (const row of data as unknown as T[]) rows.set(row.id, row);
  }
  return rows;
}

/** When each of `rows` that is in the trash is deleted, as the trash says it (`api.trash_list`). */
async function readPurges(client: SupabaseClient, tenantId: string, rows: readonly { id: string; archived_at: string | null }[]): Promise<(id: string) => string> {
  const purges = await readRows<{ id: string; purge_after: string }>(client, 'trash_list', 'id, purge_after', tenantId, rows.filter((r) => r.archived_at !== null).map((r) => r.id));
  return (id) => {
    const purge = purges.get(id);
    // Taken out of the trash, or deleted, between the two reads: neither can be said of it.
    if (!purge) throw new Error('trash_list: a file or an entry changed between two reads');
    return purge.purge_after;
  };
}

type FileRow = AssetRow & { mime: string; archived_at: string | null };

/**
 * What became of each file: its row is asked for first, and only then its picture, so that a picture
 * that can't be made or signed is never taken for a file that is gone. `pictures`: the images whose
 * pictures are shown. A file in the trash says when it is deleted, as the trash does (`api.trash_list`).
 */
async function readFiles(client: SupabaseClient, tenantId: string, ids: readonly string[], pictures: ReadonlySet<string>): Promise<Record<string, FileState>> {
  const rows = await readRows<FileRow>(client, 'asset_list', 'id, tenant_id, original_path, thumb_path, default_alt, focal_x, focal_y, mime, archived_at', tenantId, ids);
  const all = [...rows.values()];
  const [purges, previews] = await Promise.all([
    readPurges(client, tenantId, all),
    signAssetPreviews(client, all.filter((r) => r.mime.startsWith('image/') && pictures.has(r.id))),
  ]);
  return Object.fromEntries(
    ids.map((id): [string, FileState] => {
      const row = rows.get(id);
      if (!row) return [id, { state: 'gone' }];
      const url = previews[id]?.url ?? null;
      if (row.archived_at === null) return [id, { state: 'live', url }];
      return [id, { state: 'trashed', url, purgeAfter: purges(id) }];
    }),
  );
}

async function readEntries(client: SupabaseClient, tenantId: string, tenantSlug: string, ids: readonly string[]): Promise<Record<string, EntryState>> {
  const rows = await readRows<{ id: string; type: string; title: string | null; archived_at: string | null }>(client, 'entry_list', 'id, type, title, archived_at', tenantId, ids);
  const purges = await readPurges(client, tenantId, [...rows.values()]);
  return Object.fromEntries(
    ids.map((id): [string, EntryState] => {
      const row = rows.get(id);
      if (!row) return [id, { state: 'gone' }];
      const { title } = entryName(tenantSlug, row.type, row.title);
      return [id, row.archived_at === null ? { state: 'live', title } : { state: 'trashed', title, purgeAfter: purges(id) }];
    }),
  );
}
