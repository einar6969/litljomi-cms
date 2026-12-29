import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { ComparedWithDraft } from '../form/version-refs';
import { drops, readNamed } from './compare-revision';
import { failureAmong, loadEntryContext, type EntryContext } from './entry-context';
import { readEntryDetail } from './entry-detail';
import { toSaveable } from './update-draft-schema';

/** `gone`: the copy is no longer kept (its seven days are over), or was never this entry's. `cannot`: it can't be brought to the type's current schema. */
export type CompareReplacedResult = ({ ok: true } & ComparedWithDraft) | { ok: false; code: 'gone' | 'cannot' | 'auth' | 'invalid' | 'error' };
export type TakeBackDraftResult = { ok: true; version: number } | { ok: false; code: 'gone' | 'version_conflict' | 'cannot' | 'auth' | 'invalid' | 'error' };

type ReplacedRow = { tenant_id: string; entry_id: string; data: unknown; schema_version: number };

/**
 * One replaced draft, read with the editor's own session through `api.replaced_draft_by_id` (RLS), only as
 * this entry's in the entry's tenant: any other, one RLS hides and one that has expired is null. A
 * database error is thrown.
 */
async function readReplacedDraft(client: SupabaseClient, context: EntryContext, replacedId: string): Promise<ReplacedRow | null> {
  const read = await client.rpc('replaced_draft_by_id', { p_id: replacedId });
  if (read.error) throw new Error(`replaced_draft_by_id: ${read.error.code}`);
  const row = read.data as ReplacedRow | null;
  return row?.entry_id === context.entryId && row.tenant_id === context.tenantId ? row : null;
}

/**
 * What taking a replaced draft back would do: the copy and the draft, each brought to the type's current
 * schema by the function every save goes through (`toSaveable`), so what is shown is what is saved; the
 * draft version and the schema version it was made at, which `takeBackDraft` sends back; and what became
 * of the files and entries they name. As `compareRevision`, without a published version: an entry never
 * published has its replaced drafts too. Only ids come from the caller, and nothing is saved.
 */
export async function compareReplaced(client: SupabaseClient, entryId: string, replacedId: string): Promise<CompareReplacedResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context) return { ok: false, code: 'error' };
  const { type } = context;
  const [copy, draftRead] = await Promise.all([readReplacedDraft(client, context, replacedId), readEntryDetail(client, context.entryId, context.tenantId)]);
  if (draftRead.error) throw new Error(`entry_detail_by_id: ${draftRead.error.code}`);
  if (!draftRead.data) return { ok: false, code: 'error' };
  if (!copy) return { ok: false, code: 'gone' };

  const version = toSaveable(type, copy.data, copy.schema_version);
  if (!version.ok) return { ok: false, code: 'cannot' };
  const draft = toSaveable(type, draftRead.data.data, draftRead.data.schema_version);
  if (!draft.ok) {
    console.error('[cms] a comparison could not be made: the draft does not fit the current schema', { entryId });
    return { ok: false, code: 'error' };
  }
  return {
    ok: true,
    draftVersion: draftRead.data.draft_version,
    schemaVersion: type.version,
    dropsFields: copy.schema_version < type.version && drops(copy.data, version.data, type.fields),
    version: version.data,
    draft: draft.data,
    ...(await readNamed(client, context, version.data, [draft.data])),
  };
}

/**
 * A replaced draft becomes the draft again (`api.take_back_draft`; spec §5.5): an ordinary versioned save
 * of the copy, brought to the type's current schema, bound to the comparison the editor saw as a restore
 * is (`restoreRevision`): another draft version, or another schema version since, is `version_conflict`
 * and saves nothing. What it replaces is copied by the database in the same transaction. The database
 * checks again that the copy is this entry's, visible to the editor and not expired.
 */
export async function takeBackDraft(client: SupabaseClient, entryId: string, replacedId: string, expectedVersion: number, expectedSchemaVersion: number): Promise<TakeBackDraftResult> {
  const context = await loadEntryContext(client, entryId);
  if (!context) return { ok: false, code: 'error' };
  if (context.type.version !== expectedSchemaVersion) return { ok: false, code: 'version_conflict' };
  const copy = await readReplacedDraft(client, context, replacedId);
  if (!copy) return { ok: false, code: 'gone' };
  const saveable = toSaveable(context.type, copy.data, copy.schema_version);
  if (!saveable.ok) return { ok: false, code: 'cannot' };
  const { data, error, status } = await client.rpc('take_back_draft', {
    p_entry_id: context.entryId,
    p_replaced_id: replacedId,
    p_expected_version: expectedVersion,
    p_data: saveable.data,
    p_schema_version: context.type.version,
    p_title: saveable.columns.title,
    p_sort_at: saveable.columns.sortAt,
    p_preview_detail: saveable.columns.detail,
  });
  // It expired between the two reads.
  if (error?.code === 'P0001' && error.message === 'not_found') return { ok: false, code: 'gone' };
  if (error) return { ok: false, code: failureAmong({ error, status }, ['version_conflict']) };
  return typeof data === 'number' ? { ok: true, version: data } : { ok: false, code: 'error' };
}
