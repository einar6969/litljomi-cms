'use server';

import { isSingleton } from '@litljomi/cms-schema';
import { z } from 'zod';
import { compareRevision, type CompareRevisionResult } from '@/editor/server/compare-revision';
import { copyEntry, type CopyEntryResult } from '@/editor/server/copy-entry';
import { authOrError, hasSession, loadEntryContext, sessionUserId } from '@/editor/server/entry-context';
import { readEntryDetail } from '@/editor/server/entry-detail';
import { compareReplaced, takeBackDraft, type CompareReplacedResult, type TakeBackDraftResult } from '@/editor/server/replaced-drafts';
import { restoreRevision, type RestoreRevisionResult } from '@/editor/server/restore-revision';
import { createDraftIn, entryTypeOf, saveDraft, type SaveDraftResult } from '@/editor/server/save-draft';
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

export type LoadDraftResult =
  | { ok: true; version: number; data: Record<string, unknown> }
  | { ok: false; code: 'auth' | 'invalid' | 'error' };

export type { CompareReplacedResult, CompareRevisionResult, CopyEntryResult, RestoreRevisionResult, SaveDraftResult, TakeBackDraftResult, UpdateDraftSchemaResult };

/**
 * The first save of a form that has no entry yet (WR-12): makes the entry with what was written, once for each
 * `key` (`createDraftIn`). The tenant comes only from `api.my_tenants`, the type must be in its module and not a
 * single page, and the session must be the user's the form was opened for, as for every save.
 */
export async function createDraftAction(tenantSlug: string, type: string, key: string, data: unknown, expectedUserId: string, schemaVersion: number): Promise<SaveDraftResult> {
  const args = z
    .object({ tenantSlug: z.string(), type: z.string().max(MAX_NAME_LENGTH), key: z.uuid(), expectedUserId: z.uuid(), schemaVersion: draftVersion })
    .safeParse({ tenantSlug, type, key, expectedUserId, schemaVersion });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if ((await sessionUserId(client)) !== args.data.expectedUserId) return { ok: false, code: 'auth' };
    const tenant = await resolveTenant(client, args.data.tenantSlug);
    const contentType = entryTypeOf(tenant, args.data.type);
    if (!tenant || !contentType) return { ok: false, code: 'error' };
    return await createDraftIn(client, tenant.id, contentType, { key: args.data.key, data, schemaVersion: args.data.schemaVersion });
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * „Afrita færslu“ (WR-10): a new, unpublished entry with the text of another's saved draft (`copyEntry`). The
 * browser sends the entry and a random key of its own, never data: the server reads the draft with the
 * editor's session. The same key again leads to the same copy.
 */
export async function copyEntryAction(id: string, key: string): Promise<CopyEntryResult> {
  const args = z.object({ id: entryId, key: z.uuid() }).safeParse({ id, key });
  if (!args.success) return { ok: false, code: 'error' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    return await copyEntry(client, args.data.id, args.data.key);
  } catch {
    return { ok: false, code: 'error' };
  }
}

/** The most places one confirmation names, and the longest: what a copy records (editor/form/copy-checks.ts). */
const copiedPlaces = z.array(z.string().min(1).max(1000)).min(1).max(200);

/**
 * „Á enn við“ (WR-10): the places named of a copied entry are looked over (`api.confirm_copied`, under RLS).
 * The draft is not touched. The entry's tenant must be active, as for every other write of an editor's; the database
 * does not ask that itself (§4.6). `ok` only when the database has answered that it is done.
 */
export async function confirmCopiedAction(id: string, places: string[]): Promise<{ ok: boolean }> {
  const args = z.object({ id: entryId, places: copiedPlaces }).safeParse({ id, places });
  if (!args.success) return { ok: false };
  try {
    const client = await createEditorClient();
    if (!(await loadEntryContext(client, args.data.id))) return { ok: false };
    const { error } = await client.rpc('confirm_copied', { p_entry_id: args.data.id, p_places: args.data.places });
    return { ok: !error };
  } catch {
    return { ok: false };
  }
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
 * Autosave (§5.5): one save of a form's whole document, as `saveDraft` does it (editor/server/save-draft.ts,
 * which the exit endpoint shares). `options.over`: „Halda minni útgáfu“. `options.schemaVersion`: the type's
 * version the form was rendered with; a form of code before that was sent names none, and is saved as it was.
 */
export async function saveDraftAction(id: string, expectedVersion: number, data: unknown, expectedUserId: string, options: { over?: boolean; schemaVersion?: number } = {}): Promise<SaveDraftResult> {
  const args = z
    .object({
      id: entryId,
      expectedVersion: draftVersion,
      expectedUserId: z.uuid(),
      options: z.object({ over: z.boolean().optional(), schemaVersion: draftVersion.optional() }),
    })
    .safeParse({ id, expectedVersion, expectedUserId, options });
  if (!args.success) return { ok: false, code: 'invalid' };
  const { over, schemaVersion } = args.data.options;
  try {
    return await saveDraft(await createEditorClient(), {
      entry: { id: args.data.id, expectedVersion: args.data.expectedVersion, over },
      data,
      expectedUserId: args.data.expectedUserId,
      schemaVersion,
    });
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
