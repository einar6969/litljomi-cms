import 'server-only';
import { gapsOf, type Gap } from '@/editor/publish/gaps';
import type { SupabaseClient } from '@/lib/supabase/types';
import { syncSlug } from './auto-slug';
import { authOrError, failureAmong, loadEntryContext, sessionUserId, type EntryContext } from './entry-context';
import { readEntryDetail } from './entry-detail';

export type SaveDraftResult =
  /**
   * `gaps`: what the publish validator has against the draft as it was just saved (WR-05, `gapsOf`);
   * null or absent when that is not known. It says nothing of what else publishing checks.
   */
  | { ok: true; version: number; gaps?: Gap[] | null }
  /** `outdated`: the form is of another version of the type than the one deployed now. Nothing was saved. */
  | { ok: false; code: 'version_conflict' | 'outdated' | 'auth' | 'invalid' | 'error'; issues?: { path: (string | number)[]; message: string }[] };

/** The top-level fields that changed since the version the save expects: what the exit endpoint carries. */
export type DraftChange = { set: Record<string, unknown>; unset: readonly string[] };

type Save = {
  /**
   * The entry, and the draft version the form last saw. `over`: the editor was shown that version, somebody
   * else's, and chose „Halda minni útgáfu“ over it.
   */
  entry: { expectedVersion: number; over?: boolean };
  /** The type's version the form was rendered with; undefined from a form of code before it was sent. */
  schemaVersion?: number;
  /** The form's whole document, or only what changed in it, as it was typed: nothing of it is trusted. */
} & ({ data: unknown } | { change: DraftChange });

/**
 * The autosave action's save (§5.5): ids and versions already of the right shape (the caller's to check). The
 * editor's own session only. The edits belong to the user the form was opened for: a session of any other
 * user, signed in in another tab since, is answered `auth` like no session, so it never saves them. The tenant
 * and the type come from the entry as that session reads it (`loadEntryContext`), never from the caller. It
 * throws on a database error while reading; its callers answer that as `error`.
 */
export async function saveDraft(client: SupabaseClient, { entry, data, expectedUserId, schemaVersion }: { entry: Save['entry'] & { id: string }; data: unknown; expectedUserId: string; schemaVersion?: number }): Promise<SaveDraftResult> {
  if ((await sessionUserId(client)) !== expectedUserId) return { ok: false, code: 'auth' };
  const context = await loadEntryContext(client, entry.id);
  if (!context) return { ok: false, code: 'error' };
  return saveDraftIn(client, context, { entry, data, schemaVersion });
}

/**
 * One save of the draft of an entry whose session and context the caller has checked: the action's above, and
 * the exit endpoint's (t/[tenant]/save-draft).
 *
 * **Only what changed** (`change`): the fields are put into the draft as it is stored, read here with the
 * editor's session, and only when it is at the very version the save expects: at another, the fields would
 * be put into somebody else's text, so it is `version_conflict` with nothing written. A draft's document never
 * changes within a version (§4.3), and the database asks for the same version again as it saves, so a save
 * that lands between the read and the write is a conflict too. The document is then validated whole.
 *
 * **A form of another version of the type is `outdated`** and nothing is saved: a form left open across a
 * deploy that changed the type holds a document of the old shape, which would be stored as one of the new,
 * and what the new has no field for would be dropped.
 *
 * The data is checked with the type's lenient draft validator, which also strips keys the type does not
 * define (§5.3); `title` and `sort_at` come from the same type. The caller's version is passed through, so a
 * stale save is `version_conflict`: the database decides it. A field kind the form cannot edit yet is saved
 * unchanged because the form sends it back as it received it. A saved draft also brings the entry's slug in
 * step with its title: nobody sets a slug by hand. `over` is the same save, by the same version rule, through
 * `api.save_draft_over`, which keeps the draft it replaces for seven days.
 *
 * The answer to a save that was made also says what the publish validator has against the document that was
 * saved (WR-05): the parsed draft, the very object given to the database, checked under this same session by
 * the validator the worker and the preview run. It informs the form's readiness line and decides nothing:
 * publishing is exactly as strict as before, and `gapsOf` never throws, so it cannot turn a save that was made
 * into one answered as failed.
 */
export async function saveDraftIn(client: SupabaseClient, context: EntryContext, save: Save): Promise<SaveDraftResult> {
  const { entry, schemaVersion } = save;
  if (schemaVersion !== undefined && schemaVersion !== context.type.version) return { ok: false, code: 'outdated' };
  let data: unknown;
  if ('data' in save) data = save.data;
  else {
    const read = await readEntryDetail(client, context.entryId, context.tenantId);
    if (read.error) return { ok: false, code: authOrError({ error: read.error, status: read.status }) };
    if (!read.data) return { ok: false, code: 'error' };
    if (read.data.draft_version !== entry.expectedVersion) return { ok: false, code: 'version_conflict' };
    // Fields of the type as it is now don't go into a document of an older shape.
    if (read.data.schema_version !== context.type.version) return { ok: false, code: 'outdated' };
    data = withChange(read.data.data, save.change);
  }
  const parsed = context.type.draftValidator().safeParse(data);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.map((p) => (typeof p === 'number' ? p : String(p))), message: i.message }));
    return { ok: false, code: 'invalid', issues };
  }
  const { title, sortAt, detail } = context.type.queryColumns(parsed.data);
  const result = await client.rpc(entry.over === true ? 'save_draft_over' : 'save_draft', {
    p_entry_id: context.entryId,
    p_expected_version: entry.expectedVersion,
    p_data: parsed.data,
    p_schema_version: context.type.version,
    p_title: title,
    p_sort_at: sortAt,
    p_preview_detail: detail,
  });
  if (result.error) return { ok: false, code: failureAmong({ error: result.error, status: result.status }, ['version_conflict']) };
  if (typeof result.data !== 'number') return { ok: false, code: 'error' };
  await syncSlug(client, context.entryId, context.slug, title);
  return { ok: true, version: result.data, gaps: gapsOf(context.type, parsed.data) };
}

/** The stored document with the changed fields in it; anything but an object is stored as an empty one. */
function withChange(stored: unknown, { set, unset }: DraftChange): Record<string, unknown> {
  const document = new Map(typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? Object.entries(stored) : []);
  for (const [key, value] of Object.entries(set)) document.set(key, value);
  for (const key of unset) document.delete(key);
  return Object.fromEntries(document);
}
