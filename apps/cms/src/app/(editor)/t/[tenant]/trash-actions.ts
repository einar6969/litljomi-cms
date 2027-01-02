'use server';

import { isSingleton } from '@litljomi/cms-schema';
import { after } from 'next/server';
import { z } from 'zod';
import { entryName } from '@/editor/entry-name';
import { entryHref } from '@/editor/entry-url';
import { assetIdShape } from '@/editor/media/asset-metadata';
import { addressAfterRestore } from '@/editor/server/chosen-address';
import { authOrError, hasSession, loadEntryContext, type ApiError } from '@/editor/server/entry-context';
import { purgeTrashedAsEditor, type PurgeResult, type TrashUseRow } from '@/privileged/trash/purge-route';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isActive, resolveTenant, type MyTenant } from '@/lib/tenant';
import { triggerWorker } from '@/lib/worker-trigger';
import { getModule, getType } from '@/modules/registry';

// The trash (H2, docs-1.0:docs/plans/2026-12-03-trash.md sections 2, 3 and 7). Every export here is an
// endpoint any signed-in user can call with any arguments. Each action validates its arguments and
// lets RLS and the `api` functions decide, under the editor's own session (`createEditorClient`):
// the tenant comes only from `api.my_tenants`, and an item only counts if RLS shows it in that
// tenant. Moving into the trash and back is the editor's own call. Deleting for good is the
// service role's (`api.purge_entry`, `api.purge_assets`), reached only through
// privileged/trash/purge-route, which checks the session and the trash under the editor's session
// before the secret key is used. Raw database messages never reach the browser.

const id = z.uuid();
const tenantSlug = z.string().max(100);
/** The database takes at most 200 distinct ids per call (api.trash_assets and the others). */
const MAX_IDS = 200;
const assetIds = z.array(assetIdShape).min(1).max(MAX_IDS);

type Failure = 'auth' | 'invalid' | 'error';

/** An entry that uses an item, as the editor shows it: a link to it, its title and type. */
export type TrashUse = { entryId: string; href: string; title: string | null; typeLabel: string | null; where: 'draft' | 'published' };

export type TrashEntryResult = { ok: true; listPath: string } | { ok: false; code: Failure };
export type RestoreEntryResult = { ok: true; href: string } | { ok: false; code: Failure | 'slug_taken' | 'singleton_taken' };
export type { PurgeResult };
export type PurgeEntryResult = { ok: true; result: PurgeResult; uses: TrashUse[] } | { ok: false; code: Failure };

export type TrashAssetResult = 'trashed' | 'already_trashed' | 'in_use' | 'not_found' | 'tenant_inactive';
export type TrashAssetsResult = { ok: true; results: { id: string; result: TrashAssetResult; uses: TrashUse[] }[] } | { ok: false; code: Failure };
export type RestoreAssetResult = 'restored' | 'not_trashed' | 'not_found' | 'tenant_inactive';
export type RestoreAssetsResult = { ok: true; results: { id: string; result: RestoreAssetResult }[] } | { ok: false; code: Failure };
export type PurgeAssetsResult = { ok: true; results: { id: string; result: PurgeResult; uses: TrashUse[] }[] } | { ok: false; code: Failure };

const useRow = z.object({ entry_id: z.string(), type: z.string(), title: z.string().nullable(), where: z.enum(['draft', 'published']) });
const usesShape = z.array(useRow).nullish().transform((v) => v ?? []);
const trashRows = z.array(z.object({ asset_id: z.string(), result: z.enum(['trashed', 'already_trashed', 'in_use', 'not_found', 'tenant_inactive']), uses: usesShape }));
const restoreRows = z.array(z.object({ asset_id: z.string(), result: z.enum(['restored', 'not_trashed', 'not_found', 'tenant_inactive']) }));

/** Where an item is used, with links into the tenant the page resolved and each type's label. */
const usesOf = (tenant: MyTenant, rows: readonly TrashUseRow[]): TrashUse[] =>
  rows.map((row) => ({
    entryId: row.entry_id,
    href: entryHref(tenant.slug, row.type, { id: row.entry_id }),
    ...entryName(tenant.slug, row.type, row.title),
    where: row.where,
  }));

const failed = (error: ApiError, status?: number) => ({ ok: false as const, code: authOrError({ error, status }) });

/**
 * The fast path for a withdrawal the database requested on its own (trashing a published entry, or
 * restoring one still on its way off the site): as „Taka af vef" does, the worker is triggered
 * with the request's id after the response, when the entry's newest request is an unpublish that
 * is still pending. A trigger that fails, or a read that fails, is logged; the per-minute sweep
 * picks the request up (§6.1).
 */
async function triggerWithdrawal(client: SupabaseClient, entryId: string): Promise<void> {
  const { data, error } = await client.from('publication_status').select('request_id, status, latest_request_id, latest_action').eq('entry_id', entryId).maybeSingle();
  const row = data as { request_id: string; status: string; latest_request_id: string; latest_action: string } | null;
  if (error || !row || row.latest_action !== 'unpublish') return;
  if (row.request_id === row.latest_request_id && row.status !== 'pending') return;
  const requestId = row.latest_request_id;
  after(async () => {
    try {
      await triggerWorker(requestId);
    } catch (e) {
      console.error('[cms-worker] the worker trigger failed; the sweep picks the request up', { requestId }, e instanceof Error ? e.message : String(e));
    }
  });
}

/** The active tenant the slug names among the editor's own (`api.my_tenants`), or null. */
async function activeTenant(client: SupabaseClient, slug: string): Promise<MyTenant | null> {
  const tenant = await resolveTenant(client, slug);
  return tenant && isActive(tenant) ? tenant : null;
}

/** The ids among `ids` that RLS shows as files of the tenant (in the library or the trash). */
async function tenantFiles(client: SupabaseClient, tenantId: string, ids: readonly string[]): Promise<Set<string>> {
  const { data, error } = await client.from('asset_list').select('id').eq('tenant_id', tenantId).in('id', [...ids]);
  if (error) throw new Error(`asset_list: ${error.code}`);
  return new Set(((data ?? []) as { id: string }[]).map((row) => row.id));
}

/**
 * Moves an entry into the trash (`api.trash_entry`), published or not: the database requests the
 * withdrawal of a published one in the same transaction, exactly as „Taka af vef" does, and the
 * worker is triggered for it (`triggerWithdrawal`). A singleton is never trashed: its type's page
 * would create a new one. Answers with the entry's list, where the editor goes next.
 */
export async function trashEntryAction(entryId: string): Promise<TrashEntryResult> {
  const args = id.safeParse(entryId);
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const context = await loadEntryContext(client, args.data);
    if (!context || isSingleton(getModule(context.tenantSlug)!, context.type.name)) return { ok: false, code: 'error' };
    const result = await client.rpc('trash_entry', { p_entry_id: context.entryId });
    if (result.error) return failed(result.error, result.status);
    if ((result.data as { withdrawing?: unknown } | null)?.withdrawing === true) await triggerWithdrawal(client, context.entryId);
    return { ok: true, listPath: `/t/${encodeURIComponent(context.tenantSlug)}/${encodeURIComponent(context.type.name)}` };
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * Takes an entry out of the trash (`api.restore_entry`), never published by it. The database
 * refuses it when its locked slug is now another entry's (`slug_taken`) or its singleton type has
 * an entry again (`singleton_taken`). A withdrawal the restore requested is triggered as above.
 * Answers with the entry's page, by its id.
 */
export async function restoreEntryAction(entryId: string): Promise<RestoreEntryResult> {
  const args = id.safeParse(entryId);
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const context = await loadEntryContext(client, args.data);
    if (!context) return { ok: false, code: 'error' };
    const result = await client.rpc('restore_entry', { p_entry_id: context.entryId });
    if (result.error) {
      const message = result.error.code === 'P0001' ? result.error.message : undefined;
      if (message === 'slug_taken' || message === 'singleton_taken') return { ok: false, code: message };
      return failed(result.error, result.status);
    }
    await Promise.all([triggerWithdrawal(client, context.entryId), addressAfterRestore(client, context)]);
    return { ok: true, href: entryHref(context.tenantSlug, context.type.name, { id: context.entryId }) };
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * Deletes a trashed entry for good, through the privileged purge: only if RLS shows it in the
 * trash of the tenant the page resolved. The database's refusals come back as results (in use,
 * still on the site in an older version, being taken off the site).
 */
export async function purgeEntryAction(slug: string, entryId: string): Promise<PurgeEntryResult> {
  const args = z.object({ slug: tenantSlug, entryId: id }).safeParse({ slug, entryId });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const tenant = await activeTenant(client, args.data.slug);
    if (!tenant) return { ok: false, code: 'error' };
    const answer = await purgeTrashedAsEditor('entry', tenant.id, [args.data.entryId]);
    if (!answer.ok) return answer;
    const outcome = answer.outcomes[0];
    if (!outcome) return { ok: false, code: 'error' };
    return { ok: true, result: outcome.result, uses: usesOf(tenant, outcome.uses) };
  } catch {
    return { ok: false, code: 'error' };
  }
}

/**
 * Moves files of the tenant into the trash in one call (`api.trash_assets`): a file in use (by a
 * live entry's draft or any published revision) is refused, with where it is used. Ids RLS does
 * not show in the tenant are answered `not_found` without being sent. One row per distinct id, in
 * the caller's order.
 */
export async function trashAssetsAction(slug: string, ids: string[]): Promise<TrashAssetsResult> {
  const args = z.object({ slug: tenantSlug, ids: assetIds }).safeParse({ slug, ids });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const tenant = await activeTenant(client, args.data.slug);
    if (!tenant) return { ok: false, code: 'error' };
    const unique = [...new Set(args.data.ids)];
    const known = await tenantFiles(client, tenant.id, unique);
    const found = new Map<string, { id: string; result: TrashAssetResult; uses: TrashUse[] }>();
    if (known.size > 0) {
      const result = await client.rpc('trash_assets', { p_asset_ids: unique.filter((i) => known.has(i)) });
      if (result.error) return failed(result.error, result.status);
      const rows = trashRows.safeParse(result.data ?? []);
      if (!rows.success) return { ok: false, code: 'error' };
      for (const row of rows.data) found.set(row.asset_id, { id: row.asset_id, result: row.result, uses: usesOf(tenant, row.uses) });
    }
    return { ok: true, results: unique.map((i) => found.get(i) ?? { id: i, result: 'not_found', uses: [] }) };
  } catch {
    return { ok: false, code: 'error' };
  }
}

/** Takes files of the tenant out of the trash in one call (`api.restore_assets`), as `trashAssetsAction`. */
export async function restoreAssetsAction(slug: string, ids: string[]): Promise<RestoreAssetsResult> {
  const args = z.object({ slug: tenantSlug, ids: assetIds }).safeParse({ slug, ids });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const tenant = await activeTenant(client, args.data.slug);
    if (!tenant) return { ok: false, code: 'error' };
    const unique = [...new Set(args.data.ids)];
    const known = await tenantFiles(client, tenant.id, unique);
    const found = new Map<string, { id: string; result: RestoreAssetResult }>();
    if (known.size > 0) {
      const result = await client.rpc('restore_assets', { p_asset_ids: unique.filter((i) => known.has(i)) });
      if (result.error) return failed(result.error, result.status);
      const rows = restoreRows.safeParse(result.data ?? []);
      if (!rows.success) return { ok: false, code: 'error' };
      for (const row of rows.data) found.set(row.asset_id, { id: row.asset_id, result: row.result });
    }
    return { ok: true, results: unique.map((i) => found.get(i) ?? { id: i, result: 'not_found' }) };
  } catch {
    return { ok: false, code: 'error' };
  }
}

/** Deletes trashed files of the tenant for good, through the privileged purge, as `purgeEntryAction`. */
export async function purgeAssetsAction(slug: string, ids: string[]): Promise<PurgeAssetsResult> {
  const args = z.object({ slug: tenantSlug, ids: assetIds }).safeParse({ slug, ids });
  if (!args.success) return { ok: false, code: 'invalid' };
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const tenant = await activeTenant(client, args.data.slug);
    if (!tenant) return { ok: false, code: 'error' };
    const answer = await purgeTrashedAsEditor('asset', tenant.id, args.data.ids);
    if (!answer.ok) return answer;
    return { ok: true, results: answer.outcomes.map((o) => ({ id: o.id, result: o.result, uses: usesOf(tenant, o.uses) })) };
  } catch {
    return { ok: false, code: 'error' };
  }
}
