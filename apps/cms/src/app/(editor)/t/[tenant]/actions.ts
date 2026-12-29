'use server';

import { isSingleton } from '@litljomi/cms-schema';
import { z } from 'zod';
import { syncSlug } from '@/editor/server/auto-slug';
import { compareRevision, type CompareRevisionResult } from '@/editor/server/compare-revision';
import { authOrError, failureAmong, hasSession, loadEntryContext, sessionUserId } from '@/editor/server/entry-context';
import { readEntryDetail } from '@/editor/server/entry-detail';
import { gapsOf, type Gap } from '@/editor/publish/gaps';
import { compareReplaced, takeBackDraft, type CompareReplacedResult, type TakeBackDraftResult } from '@/editor/server/replaced-drafts';
import { restoreRevision, type RestoreRevisionResult } from '@/editor/server/restore-revision';
import { openSingleton, type OpenSingletonResult } from '@/editor/server/singleton';
import { updateDraftSchema, type UpdateDraftSchemaResult } from '@/editor/server/update-draft-schema';
import { createEditorClient } from '@/lib/supabase/server';
import { isActive, resolveTenant } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';

// Every export here is an endpoint any signed-in user can call with any arguments. Each action
// validates its arguments, uses only the editor's own session (`createEditorClient`) and lets RLS
// and the `api` functions decide; nothing here trusts a tenant or a version the caller names.

const entryId = z.uuid();
const draftVersion = z.number().int().min(1).max(2_147_483_647);
const MAX_NAME_LENGTH = 100;

export type SaveDraftResult =
  /**
   * `gaps`: what the publish validator has against the draft as it was just saved (WR-05, `gapsOf`);
   * null or absent when that is not known. It says nothing of what else publishing checks.
   */
  | { ok: true; version: number; gaps?: Gap[] | null }
  | { ok: false; code: 'version_conflict' | 'auth' | 'invalid' | 'error'; issues?: { path: (string | number)[]; message: string }[] };

export type LoadDraftResult =
  | { ok: true; version: number; data: Record<string, unknown> }
  | { ok: false; code: 'auth' | 'invalid' | 'error' };

export type { CompareReplacedResult, CompareRevisionResult, RestoreRevisionResult, TakeBackDraftResult, UpdateDraftSchemaResult };

/**
 * Creates an entry and its empty draft in a tenant the editor is a member of. The tenant comes
 * only from `api.my_tenants` and the type must be in that tenant's module and not a singleton (a
 * singleton is opened with `openSingletonAction`). Throws on any failure; the form shows one
 * generic message.
 */
export async function createEntryAction(tenantSlug: string, type: string): Promise<{ entryId: string }> {
  if (typeof tenantSlug !== 'string' || typeof type !== 'string' || type.length > MAX_NAME_LENGTH) throw new Error('create_entry: invalid arguments');
  const client = await createEditorClient();
  const tenant = await resolveTenant(client, tenantSlug);
  const contentType = tenant && isActive(tenant) ? getType(tenant.slug, type) : undefined;
  if (!tenant || !contentType) throw new Error('create_entry: unknown tenant or type');
  if (isSingleton(getModule(tenant.slug)!, contentType.name)) throw new Error('create_entry: singleton type');
  const { data, error } = await client.rpc('create_entry', {
    p_tenant_id: tenant.id,
    p_type: contentType.name,
    p_slug: null,
    p_schema_version: contentType.version,
  });
  if (error || typeof data !== 'string') throw new Error(`create_entry: ${error?.code ?? 'no id'}`);
  return { entryId: data };
}

/**
 * Opens a singleton type (§10.1): its one entry, created on first open. The tenant comes only from
 * `api.my_tenants`; the type must be a singleton in that tenant's module. Never throws.
 */
export async function openSingletonAction(tenantSlug: string, type: string): Promise<OpenSingletonResult> {
  if (typeof tenantSlug !== 'string' || typeof type !== 'string' || type.length > MAX_NAME_LENGTH) return { ok: false, code: 'error' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const tenant = await resolveTenant(client, tenantSlug);
    const contentType = tenant && isActive(tenant) ? getType(tenant.slug, type) : undefined;
    if (!tenant || !contentType || !isSingleton(getModule(tenant.slug)!, contentType.name)) return { ok: false, code: 'error' };
    return await openSingleton(client, tenant.id, contentType);
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * Autosave (§5.5). The data is checked with the type's lenient draft validator, which also strips
 * keys the type does not define (§5.3); `title` and `sort_at` come from the same type. The caller's
 * version is passed through, so a stale save is `version_conflict`. A field kind the form cannot
 * edit yet is saved unchanged because the form sends it back as it received it. `expectedUserId`
 * is the user the form was opened for; a session of any other user is answered `auth`. A saved
 * draft also brings the entry's slug in step with its title: nobody sets a slug by hand.
 *
 * The answer to a save that was made also says what the publish validator has against the document
 * that was saved (WR-05): the parsed draft, the very object given to `save_draft`, checked under this
 * same session by the validator the worker and the preview run. It informs the form's readiness line
 * and decides nothing: publishing is exactly as strict as before, and `gapsOf` never throws, so it
 * cannot turn a save that was made into one answered as failed.
 *
 * `over`: the editor was shown a newer version and chose „Halda minni útgáfu“ over it. The same save, by
 * the same version rule, through `api.save_draft_over`, which keeps the draft it replaces for seven days.
 */
export async function saveDraftAction(id: string, expectedVersion: number, data: unknown, expectedUserId: string, options: { over?: boolean } = {}): Promise<SaveDraftResult> {
  const args = z
    .object({ id: entryId, expectedVersion: draftVersion, expectedUserId: z.uuid(), options: z.object({ over: z.boolean().optional() }) })
    .safeParse({ id, expectedVersion, expectedUserId, options });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    // The edits belong to the user the form was opened for: another account's session (signed in
    // in another tab since) is answered like no session, so it never saves them.
    if ((await sessionUserId(client)) !== args.data.expectedUserId) return { ok: false, code: 'auth' };
    const context = await loadEntryContext(client, args.data.id);
    if (!context) return { ok: false, code: 'error' };
    const parsed = context.type.draftValidator().safeParse(data);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => ({ path: i.path.map((p) => (typeof p === 'number' ? p : String(p))), message: i.message }));
      return { ok: false, code: 'invalid', issues };
    }
    const { title, sortAt, detail } = context.type.queryColumns(parsed.data);
    const result = await client.rpc(args.data.options.over === true ? 'save_draft_over' : 'save_draft', {
      p_entry_id: context.entryId,
      p_expected_version: args.data.expectedVersion,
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
  } catch {
    return { ok: false, code: 'error' };
  }
}

const draftRow = z.object({ data: z.unknown(), draft_version: draftVersion });
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The entry's current draft and its version, read after a stale save so the editor can compare it
 * with their own values (§5.5, M2-11). Read like the entry page reads it: `readEntryDetail` under
 * the editor's session, in the tenant `loadEntryContext` found; data that is not an object reads as
 * empty, as on the page.
 */
export async function loadDraftAction(id: string): Promise<LoadDraftResult> {
  const args = entryId.safeParse(id);
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const context = await loadEntryContext(client, args.data);
    if (!context) return { ok: false, code: 'error' };
    const result = await readEntryDetail(client, context.entryId, context.tenantId);
    if (result.error) return { ok: false, code: authOrError({ error: result.error, status: result.status }) };
    const row = draftRow.safeParse(result.data);
    if (!row.success) return { ok: false, code: 'error' };
    return { ok: true, version: row.data.draft_version, data: isObject(row.data.data) ? row.data.data : {} };
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * Updates an outdated draft (§5.3; plan M2-14): the server reads the stored draft, upcasts it to
 * the type's current version and saves it as a normal versioned update (`updateDraftSchema`). The
 * browser sends only the entry and the version it saw, never data.
 */
export async function updateDraftSchemaAction(id: string, expectedVersion: number): Promise<UpdateDraftSchemaResult> {
  const args = z.object({ id: entryId, expectedVersion: draftVersion }).safeParse({ id, expectedVersion });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    return await updateDraftSchema(client, args.data.id, args.data.expectedVersion);
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * What restoring a published revision would do (decision 111.2): the revision, the newest published
 * version and the draft, each as a save would store it now, and what became of the files and entries
 * they name (`compareRevision`). Read with the editor's session; it saves nothing. The browser sends
 * only the entry and the revision.
 */
export async function compareRevisionAction(id: string, revisionId: string): Promise<CompareRevisionResult> {
  const args = z.object({ id: entryId, revisionId: z.uuid() }).safeParse({ id, revisionId });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    return await compareRevision(client, args.data.id, args.data.revisionId);
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * Restores a published revision into the draft (§5.5; plan M2-16): the server reads the revision
 * with the editor's session, upcasts it to the type's current version and saves it as a normal
 * versioned update (`restoreRevision`); publishing it is a separate, normal publish. The browser
 * sends only the entry, the revision and the two versions its comparison was made at
 * (`compareRevisionAction`), never data: a draft or a schema that changed since is `version_conflict`.
 */
export async function restoreRevisionAction(id: string, revisionId: string, expectedVersion: number, expectedSchemaVersion: number): Promise<RestoreRevisionResult> {
  const args = z
    .object({ id: entryId, revisionId: z.uuid(), expectedVersion: draftVersion, expectedSchemaVersion: draftVersion })
    .safeParse({ id, revisionId, expectedVersion, expectedSchemaVersion });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    return await restoreRevision(client, args.data.id, args.data.revisionId, args.data.expectedVersion, args.data.expectedSchemaVersion);
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * What taking a replaced draft back would do (§5.5): the copy beside the draft, each as a save would store
 * it now (`compareReplaced`). Read with the editor's session; it saves nothing. The browser sends only the
 * entry and the copy's id.
 */
export async function compareReplacedAction(id: string, replacedId: string): Promise<CompareReplacedResult> {
  const args = z.object({ id: entryId, replacedId: z.uuid() }).safeParse({ id, replacedId });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    return await compareReplaced(client, args.data.id, args.data.replacedId);
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * Takes a replaced draft back into the draft (§5.5; `takeBackDraft`). The browser sends only the entry,
 * the copy and the two versions its comparison was made at, never data: a draft or a schema that changed
 * since is `version_conflict`.
 */
export async function takeBackDraftAction(id: string, replacedId: string, expectedVersion: number, expectedSchemaVersion: number): Promise<TakeBackDraftResult> {
  const args = z
    .object({ id: entryId, replacedId: z.uuid(), expectedVersion: draftVersion, expectedSchemaVersion: draftVersion })
    .safeParse({ id, replacedId, expectedVersion, expectedSchemaVersion });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    return await takeBackDraft(client, args.data.id, args.data.replacedId, args.data.expectedVersion, args.data.expectedSchemaVersion);
  } catch {
    return { ok: false, code: 'error' };
  }
}
