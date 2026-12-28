import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { loadEntryContext } from './entry-context';
import { upcastAndSave, type UpdateDraftSchemaResult } from './update-draft-schema';

export type RestoreRevisionResult = UpdateDraftSchemaResult;

type RevisionRow = { tenant_id: string; entry_id: string; data: unknown; schema_version: number };

/**
 * Restore from a revision (spec §5.5 "copies its data into the draft (a normal versioned save).
 * Revisions are never modified"; §7.1; plan M2-16). The revision is read with the editor's own
 * session through `api.revision_detail_by_id`, only as a revision of this entry in the entry's
 * tenant; its data is upcast from the version it was written at to the type's current version
 * (M2-05), stripped of unknown keys by the type's draft validator and saved through
 * `api.restore_draft`, expecting the version the editor saw: `api.save_draft`'s save, and in the
 * same transaction the tenant's activity record of who restored from which publication (decision
 * 107, §4.7). The database checks again that the revision is this entry's and visible to the
 * editor. Only ids and that version come from the caller.
 *
 * A revision that is not visible or not this entry's is the generic `error`. A failing transform,
 * a gap in the chain or a revision newer than the deployed type is `upcast_failed`; upcast data the
 * validator refuses is `invalid`. A database error on a read is thrown.
 */
export async function restoreRevision(client: SupabaseClient, entryId: string, revisionId: string, expectedVersion: number): Promise<RestoreRevisionResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context) return { ok: false, code: 'error' };
  const read = await client.rpc('revision_detail_by_id', { p_revision_id: revisionId });
  if (read.error) throw new Error(`revision_detail_by_id: ${read.error.code}`);
  const revision = read.data as RevisionRow | null;
  if (revision?.entry_id !== context.entryId || revision.tenant_id !== context.tenantId) return { ok: false, code: 'error' };

  return upcastAndSave(client, context, revision.data, revision.schema_version, expectedVersion, revisionId);
}
