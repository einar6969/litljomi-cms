import 'server-only';
import { UpcastError, type ContentType } from '@litljomi/cms-schema';
import type { SupabaseClient } from '@/lib/supabase/types';
import { failureAmong, loadEntryContext, type EntryContext } from './entry-context';
import { readEntryDetail } from './entry-detail';

export type UpdateDraftSchemaResult =
  | { ok: true; version: number }
  | { ok: false; code: 'version_conflict' | 'draft_locked' | 'upcast_failed' | 'invalid' | 'auth' | 'error' };

/**
 * Brings an outdated draft to its type's current schema version (spec §5.3; plan M2-14): the
 * stored draft is read with the editor's own session (RLS), upcast through the type's transforms,
 * stripped of unknown keys by the type's draft validator and saved through `api.save_draft` as a
 * normal versioned update, expecting the version the editor saw. Nothing the browser sends is
 * saved: only the entry id and the expected version come from the caller.
 *
 * A draft already at the current version (updated in another tab) is not saved again. A failing
 * transform, a gap in the chain or a draft newer than the deployed type is `upcast_failed`; upcast
 * data the validator refuses is `invalid`. A database error on a read is thrown.
 */
export async function updateDraftSchema(client: SupabaseClient, entryId: string, expectedVersion: number): Promise<UpdateDraftSchemaResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context) return { ok: false, code: 'error' };
  const { type } = context;
  const read = await readEntryDetail(client, context.entryId, context.tenantId);
  if (read.error) throw new Error(`entry_detail_by_id: ${read.error.code}`);
  const draft = read.data;
  if (!draft) return { ok: false, code: 'error' };
  if (draft.schema_version === type.version) return { ok: true, version: draft.draft_version };
  if (draft.draft_version !== expectedVersion) return { ok: false, code: 'version_conflict' };

  return upcastAndSave(client, context, draft.data, draft.schema_version, expectedVersion);
}

export type Saveable =
  | { ok: true; data: Record<string, unknown>; columns: { title: string | null; sortAt: string | null; detail: string | null } }
  | { ok: false; code: 'upcast_failed' | 'invalid' };

/**
 * Data written at `fromVersion` as a save of it would store it now: upcast through the type's
 * transforms (M2-05), stripped of unknown keys by the type's draft validator, with its query
 * columns. It writes nothing. The comparison with an earlier version (compare-revision) and every
 * save below go through it, so what the editor is shown is what a restore saves (decision 111.2).
 */
export function toSaveable(type: ContentType, data: unknown, fromVersion: number): Saveable {
  let upcast: unknown;
  try {
    upcast = type.upcast(data, fromVersion);
  } catch (error) {
    if (error instanceof UpcastError) return { ok: false, code: 'upcast_failed' };
    throw error;
  }
  const parsed = type.draftValidator().safeParse(upcast);
  if (!parsed.success) return { ok: false, code: 'invalid' };
  return { ok: true, data: parsed.data, columns: type.queryColumns(parsed.data) };
}

/**
 * Data written at `fromVersion`, brought to the type's current version (`toSaveable`) and saved as
 * the entry's draft (spec §5.3, §5.5), expecting `expectedVersion`. Used by the outdated-draft
 * update (M2-14), which saves through `api.save_draft`, and by restore from a revision (M2-16),
 * which names the revision the data came from (`restoredFrom`) and saves through
 * `api.restore_draft`: the same save, with its `draft.restored` activity row written in the same
 * transaction (decision 107, §4.7). That function passes `save_draft`'s errors through unchanged,
 * so both answer with the same codes.
 */
export async function upcastAndSave(
  client: SupabaseClient,
  context: EntryContext,
  data: unknown,
  fromVersion: number,
  expectedVersion: number,
  restoredFrom?: string,
): Promise<UpdateDraftSchemaResult> {
  const saveable = toSaveable(context.type, data, fromVersion);
  if (!saveable.ok) return saveable;
  const save = {
    p_entry_id: context.entryId,
    p_expected_version: expectedVersion,
    p_data: saveable.data,
    p_schema_version: context.type.version,
    p_title: saveable.columns.title,
    p_sort_at: saveable.columns.sortAt,
    p_preview_detail: saveable.columns.detail,
  };
  const result =
    restoredFrom === undefined ? await client.rpc('save_draft', save) : await client.rpc('restore_draft', { ...save, p_revision_id: restoredFrom });
  if (result.error) return { ok: false, code: failureAmong({ error: result.error, status: result.status }, ['version_conflict', 'draft_locked']) };
  return typeof result.data === 'number' ? { ok: true, version: result.data } : { ok: false, code: 'error' };
}
