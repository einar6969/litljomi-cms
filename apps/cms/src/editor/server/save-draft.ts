import 'server-only';
import { isSingleton, type ContentType } from '@litljomi/cms-schema';
import { z } from 'zod';
import { gapsOf, type Gap } from '@/editor/publish/gaps';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isActive } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';
import { syncSlug } from './auto-slug';
import { authOrError, failureAmong, loadEntryContext, sessionUserId, type EntryContext } from './entry-context';
import { readEntryDetail } from './entry-detail';

/**
 * `entryId`: from a save that was to make the entry (`createDraftIn`), the entry there is now. `made`: it was
 * there already, from an earlier try whose answer was lost, and nothing of this one was saved: the form saves
 * into it at version 1.
 */
export type SaveDraftResult =
  /**
   * `gaps`: what the publish validator has against the draft as it was just saved (WR-05, `gapsOf`);
   * null or absent when that is not known. It says nothing of what else publishing checks.
   */
  | { ok: true; version: number; gaps?: Gap[] | null; entryId?: string }
  /**
   * `outdated`: the form is of another version of the type than the one deployed now. `draft_locked`: a time is set
   * for the draft to be published, and nothing changes it until then (§6.1). Nothing was saved.
   */
  | { ok: false; code: 'version_conflict' | 'draft_locked' | 'outdated' | 'made' | 'auth' | 'invalid' | 'error'; issues?: { path: (string | number)[]; message: string }[]; entryId?: string };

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
 * and what the new has no field for would be dropped. That is the one rule for every way a form saves, a first
 * draft's included (`createDraftIn`): the version the draft is **stored** at refuses nothing here. After code is
 * rolled back a draft can be newer than the type; its form opens and saves, by the exit endpoint as well.
 *
 * The data is checked with the type's lenient draft validator, which also strips keys the type does not
 * define (§5.3); `title` and `sort_at` come from the same type. The caller's version is passed through, so a
 * stale save is `version_conflict`: the database decides it. A field kind the form cannot edit yet is saved
 * unchanged because the form sends it back as it received it. A saved draft also brings the entry's slug in
 * step with its title, unless an editor chose its address (decision 122.6), which the database then keeps. `over` is the same save, by the same version rule, through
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
    data = withChange(read.data.data, save.change);
  }
  const parsed = context.type.draftValidator().safeParse(data);
  if (!parsed.success) return invalid(parsed.error);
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
  if (result.error) return { ok: false, code: failureAmong({ error: result.error, status: result.status }, ['version_conflict', 'draft_locked']) };
  if (typeof result.data !== 'number') return { ok: false, code: 'error' };
  await syncSlug(client, context.entryId, context.slug, title);
  return { ok: true, version: result.data, gaps: gapsOf(context.type, parsed.data) };
}

const invalid = (error: z.ZodError): SaveDraftResult => ({
  ok: false,
  code: 'invalid',
  issues: error.issues.map((i) => ({ path: i.path.map((p) => (typeof p === 'number' ? p : String(p))), message: i.message })),
});

/** A tenant of the caller's, as `api.my_tenants` answered it under their session. */
type MemberTenant = { id: string; slug: string; status: string };

/** The type a new entry may be made of: in the active tenant's module, and not a single page, whose one entry is opened. */
export function entryTypeOf(tenant: MemberTenant | null, name: string): ContentType | null {
  const type = tenant && isActive(tenant) ? getType(tenant.slug, name) : undefined;
  return tenant && type && !isSingleton(getModule(tenant.slug)!, type.name) ? type : null;
}

const madeRow = z.object({ entry_id: z.uuid(), created: z.boolean() });

/** What an entry is made of: its first document, valid for a draft of the type, and for a copy the places to look over. */
export type NewDraft = { key: string; data: Record<string, unknown>; checks?: readonly { place: string; value_hash: string }[] };

/**
 * An entry and its first draft (`api.create_entry_with_draft`), once for each key: `created` is false where the
 * key had made one already, and nothing was written. The type is the caller's to check (`entryTypeOf`), and so
 * is the document. Nothing here names a slug, a version or anything of publication: the slug follows from the
 * title, as after any save (decision 81).
 */
export async function makeEntry(client: SupabaseClient, tenantId: string, type: ContentType, { key, data, checks = [] }: NewDraft): Promise<{ ok: true; entryId: string; created: boolean } | { ok: false; code: 'auth' | 'error' }> {
  const { title, sortAt, detail } = type.queryColumns(data);
  const result = await client.rpc('create_entry_with_draft', {
    p_tenant_id: tenantId,
    p_type: type.name,
    p_creation_key: key,
    p_data: data,
    p_schema_version: type.version,
    p_title: title,
    p_sort_at: sortAt,
    p_preview_detail: detail,
    p_checks: checks,
  });
  if (result.error) return { ok: false, code: authOrError({ error: result.error, status: result.status }) };
  const made = madeRow.safeParse(result.data);
  if (!made.success) return { ok: false, code: 'error' };
  const { entry_id: entryId, created } = made.data;
  if (created) await syncSlug(client, entryId, null, title);
  return { ok: true, entryId, created };
}

/**
 * The first save of a form that has no entry yet (WR-12; spec §5.5), for a session and a type the caller has
 * checked: the action's, and the exit endpoint's. It is held to what every save is held to. Sent again after
 * its answer was lost it makes no second entry: the key answers the first, and **nothing of this one is written**
 * (`made`). The form that is still there then saves into it at version 1, by the version rule. The server must not
 * do it here: a first try that was held up on the way would come after the second, and put older text over newer.
 */
export async function createDraftIn(client: SupabaseClient, tenantId: string, type: ContentType, { key, data, schemaVersion }: { key: string; data: unknown; schemaVersion: number }): Promise<SaveDraftResult> {
  if (schemaVersion !== type.version) return { ok: false, code: 'outdated' };
  const parsed = type.draftValidator().safeParse(data);
  if (!parsed.success) return invalid(parsed.error);
  const made = await makeEntry(client, tenantId, type, { key, data: parsed.data });
  if (!made.ok) return made;
  const { entryId } = made;
  if (made.created) return { ok: true, version: 1, gaps: gapsOf(type, parsed.data), entryId };
  return { ok: false, code: 'made', entryId };
}

/** The stored document with the changed fields in it; anything but an object is stored as an empty one. */
function withChange(stored: unknown, { set, unset }: DraftChange): Record<string, unknown> {
  const document = new Map(typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? Object.entries(stored) : []);
  for (const [key, value] of Object.entries(set)) document.set(key, value);
  for (const key of unset) document.delete(key);
  return Object.fromEntries(document);
}
