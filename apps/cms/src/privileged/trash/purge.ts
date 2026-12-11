import 'server-only';
import { z } from 'zod';
import type { SupabaseClient } from '@/lib/supabase/types';

/**
 * The editor's „Eyða endanlega" (docs-1.0:docs/plans/2026-12-03-trash.md section 3; spec §4.6): permanent
 * deletion of items in the trash, which only the service role may do (`api.purge_entry`,
 * `api.purge_assets`). The editor reaches them only through this code, as the preview token route
 * reaches the preview secret:
 *
 *   1. the session is verified with Supabase Auth (`getUser`, never the cookie's own claims);
 *   2. each id is looked up in `api.trash_list` with the editor's own session, so RLS decides: an
 *      item of a tenant the editor is not a member of, one that is not in the trash, or one of
 *      another tenant than the page resolved, reads as nothing and is answered `not_found`;
 *   3. only then is the secret-key client created (`admin`, a factory, so it does not exist before
 *      the checks pass), and the purge function called with `p_actor` = the verified user. The
 *      function checks the membership again and holds its own refusals (in use, still public, a
 *      request in flight), which come back as they are.
 *
 * Nothing the browser sends reaches the purge functions but ids RLS showed to this user.
 */

export type PurgeDeps = {
  /** The editor's client: the publishable key and the editor's session. */
  editor: SupabaseClient;
  /** Creates the secret-key client (`createAdminClient`), called only after the checks pass. */
  admin: () => SupabaseClient;
};

/** Where an item is used (`private.trash_uses`): an entry's draft, or its published revision. */
export type TrashUseRow = { entry_id: string; type: string; title: string | null; where: 'draft' | 'published' };

export const PURGE_RESULTS = ['deleted', 'not_found', 'not_trashed', 'tenant_inactive', 'in_use', 'in_flight', 'still_public'] as const;
export type PurgeResult = (typeof PURGE_RESULTS)[number];

export type PurgeOutcome = { id: string; result: PurgeResult; uses: TrashUseRow[] };

export type PurgeAnswer = { ok: true; outcomes: PurgeOutcome[] } | { ok: false; code: 'auth' | 'error' };

const useRow = z.object({ entry_id: z.string(), type: z.string(), title: z.string().nullable(), where: z.enum(['draft', 'published']) });
const uses = z.array(useRow).nullish().transform((v) => v ?? []);
const entryAnswer = z.object({ result: z.enum(PURGE_RESULTS), uses });
const assetAnswer = z.array(z.object({ asset_id: z.string(), result: z.enum(PURGE_RESULTS), uses }));

/** The verified user's id, or null when Auth refuses the session or there is none. */
async function verifiedUser(editor: SupabaseClient): Promise<string | null> {
  try {
    const { data, error } = await editor.auth.getUser();
    return error ? null : (data.user?.id ?? null);
  } catch {
    return null;
  }
}

/**
 * The ids among `ids` that the editor's own session sees in the trash, of this kind and tenant.
 * Null when the session was refused on the way (401); a database error is thrown with its code.
 */
async function visibleInTrash(editor: SupabaseClient, kind: 'entry' | 'asset', tenantId: string, ids: readonly string[]): Promise<Set<string> | null> {
  const { data, error, status } = await editor.from('trash_list').select('id').eq('tenant_id', tenantId).eq('kind', kind).in('id', [...ids]);
  if (error) {
    if (status === 401) return null;
    throw new Error(`trash_list: ${error.code}`);
  }
  return new Set(((data ?? []) as { id: string }[]).map((row) => row.id));
}

const notFound = (id: string): PurgeOutcome => ({ id, result: 'not_found', uses: [] });

/**
 * Deletes trashed items of one tenant for good, in the caller's order of ids (each once). The
 * caller has validated the ids' shape and resolved the tenant with the editor's session. A failed
 * purge call is thrown with its code only.
 */
export async function purgeTrashed(deps: PurgeDeps, kind: 'entry' | 'asset', tenantId: string, ids: readonly string[]): Promise<PurgeAnswer> {
  const userId = await verifiedUser(deps.editor);
  if (userId === null) return { ok: false, code: 'auth' };
  const unique = [...new Set(ids)];
  if (unique.length === 0) return { ok: true, outcomes: [] };
  const visible = await visibleInTrash(deps.editor, kind, tenantId, unique);
  if (visible === null) return { ok: false, code: 'auth' };
  if (visible.size === 0) return { ok: true, outcomes: unique.map(notFound) };

  // Every check has passed: only now the secret key.
  const admin = deps.admin();
  const found = new Map<string, PurgeOutcome>();
  if (kind === 'entry') {
    for (const id of unique.filter((i) => visible.has(i))) {
      const { data, error } = await admin.rpc('purge_entry', { p_entry_id: id, p_actor: userId });
      if (error) throw new Error(`purge_entry: ${error.code}`);
      const answer = entryAnswer.parse(data);
      found.set(id, { id, result: answer.result, uses: answer.uses });
    }
  } else {
    const { data, error } = await admin.rpc('purge_assets', { p_asset_ids: unique.filter((i) => visible.has(i)), p_actor: userId });
    if (error) throw new Error(`purge_assets: ${error.code}`);
    for (const row of assetAnswer.parse(data ?? [])) found.set(row.asset_id, { id: row.asset_id, result: row.result, uses: row.uses });
  }
  return { ok: true, outcomes: unique.map((id) => found.get(id) ?? notFound(id)) };
}
