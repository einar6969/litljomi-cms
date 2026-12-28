import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { HISTORY_COLUMNS, HISTORY_LIMIT, toSummary, type HistoryRow, type RevisionSummary } from '../revisions';
import { loadEntryContext, type EntryContext } from './entry-context';
import { upcastAndSave, type UpdateDraftSchemaResult } from './update-draft-schema';

export type { RevisionSummary };
export { HISTORY_LIMIT };

export type RestoreRevisionResult = UpdateDraftSchemaResult;

type RevisionRow = { tenant_id: string; entry_id: string; data: unknown; schema_version: number };

/**
 * An entry's published revisions, newest first, read from `api.revision_list` with the editor's
 * own session (RLS: members of the entry's tenant only), filtered to the tenant the page resolved.
 * Who published each is the account's id and whether it is the reader; the panel asks for the others'
 * names when it opens (form/publisher-loader). `userId` is the reader, as Supabase Auth verified them for this request (`requireUserId`), so
 * the history asks Auth nothing itself. A database error is thrown.
 */
export async function loadRevisionHistory(client: SupabaseClient, tenantId: string, entryId: string, userId: string): Promise<RevisionSummary[]> {
  const { data, error } = await client
    .from('revision_list')
    .select(HISTORY_COLUMNS)
    .eq('entry_id', entryId)
    .eq('tenant_id', tenantId)
    .order('committed_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(HISTORY_LIMIT);
  if (error) throw new Error(`revision_list: ${error.code}`);
  return (data as HistoryRow[]).map((r) => toSummary(r, userId));
}

/**
 * One revision, read with the editor's own session through `api.revision_detail_by_id`, only as a
 * revision of this entry in the entry's tenant: any other, and one RLS hides, is null. A database
 * error is thrown.
 */
export async function readRevision(client: SupabaseClient, context: EntryContext, revisionId: string): Promise<RevisionRow | null> {
  const read = await client.rpc('revision_detail_by_id', { p_revision_id: revisionId });
  if (read.error) throw new Error(`revision_detail_by_id: ${read.error.code}`);
  const revision = read.data as RevisionRow | null;
  return revision?.entry_id === context.entryId && revision.tenant_id === context.tenantId ? revision : null;
}

/**
 * Restore from a revision (spec §5.5 "copies its data into the draft (a normal versioned save).
 * Revisions are never modified"; §7.1; plan M2-16). The revision is read with the editor's own
 * session, only as this entry's (`readRevision`); its data is upcast from the version it was written
 * at to the type's current version (M2-05), stripped of unknown keys by the type's draft validator
 * and saved through `api.restore_draft`, expecting the version the editor saw: `api.save_draft`'s save, and in the
 * same transaction the tenant's activity record of who restored from which publication (decision
 * 107, §4.7). The database checks again that the revision is this entry's and visible to the
 * editor. Only ids and the two versions come from the caller.
 *
 * The restore is bound to the comparison the editor saw (compare-revision, decision 111.2): the draft
 * version, which the database holds it to, and the type's schema version the comparison was made at.
 * Another schema version now (a deploy in between) would save something else than was shown, so it is
 * refused before the revision is read, with the code of a draft that changed.
 *
 * A revision that is not visible or not this entry's is the generic `error`. A failing transform,
 * a gap in the chain or a revision newer than the deployed type is `upcast_failed`; upcast data the
 * validator refuses is `invalid`. A database error on a read is thrown.
 */
export async function restoreRevision(client: SupabaseClient, entryId: string, revisionId: string, expectedVersion: number, expectedSchemaVersion: number): Promise<RestoreRevisionResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context) return { ok: false, code: 'error' };
  if (context.type.version !== expectedSchemaVersion) return { ok: false, code: 'version_conflict' };
  const revision = await readRevision(client, context, revisionId);
  if (!revision) return { ok: false, code: 'error' };

  return upcastAndSave(client, context, revision.data, revision.schema_version, expectedVersion, revisionId);
}
