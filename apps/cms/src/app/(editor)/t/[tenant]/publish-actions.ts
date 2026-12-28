'use server';

import { after } from 'next/server';
import { z } from 'zod';
import { authOrError, failureAmong, hasSession, loadEntryContext, type ApiError } from '@/editor/server/entry-context';
import { entrySiteLink, readSiteBase } from '@/editor/server/site-link';
import { createEditorClient } from '@/lib/supabase/server';
import { triggerWorker } from '@/lib/worker-trigger';

// Publish and unpublish (spec §6.1; plan Task 25, decisions 9 and 37.8). Every export here is an
// endpoint any signed-in user can call with any arguments. Each validates its arguments, uses only
// the editor's own session (`createEditorClient`; never privileged/ or the secret key), resolves the
// entry's tenant only through `api.entry_list` and `api.my_tenants` (active tenant, type in its
// module: `loadEntryContext`), and lets RLS and the `api` functions decide. The worker is then
// triggered with the request ID only, after the response; it trusts nothing but the database.

const entryId = z.uuid();
const draftVersion = z.number().int().min(1).max(2_147_483_647);
const requestId = z.uuid();

export type PublishError = 'invalid' | 'auth' | 'version_conflict' | 'tenant_inactive' | 'not_published' | 'error';
export type PublishActionResult = { requestId: string } | { error: PublishError };

type RpcAnswer = { data: unknown; error: ApiError | null; status?: number };

/** A failed request call: the codes the panel has its own text for, else the generic error. */
function errorOf(error: ApiError, status: number | undefined): PublishError {
  if (error.code === 'P0001' && error.message === 'tenant_inactive') return 'tenant_inactive';
  if (error.code === 'P0001' && error.message === 'not_published') return 'not_published';
  return failureAmong({ error, status }, ['version_conflict']);
}

/**
 * The shared path of both actions: session, entry context, the request RPC, then the fast-path
 * trigger with `after()` (decision 9). A trigger that fails is logged; the per-minute sweep picks
 * the request up (§6.1).
 */
async function request(
  id: string,
  call: (client: Awaited<ReturnType<typeof createEditorClient>>, entry: string) => PromiseLike<RpcAnswer>,
  failure: (error: ApiError, status: number | undefined) => PublishError = errorOf,
): Promise<PublishActionResult> {
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { error: 'auth' };
    const context = await loadEntryContext(client, id);
    if (!context) return { error: 'error' };
    const result = await call(client, context.entryId);
    if (result.error) return { error: failure(result.error, result.status) };
    const created = requestId.safeParse(result.data);
    if (!created.success) return { error: 'error' };
    const newId = created.data;
    after(async () => {
      try {
        await triggerWorker(newId);
      } catch (error) {
        console.error('[cms-worker] the worker trigger failed; the sweep picks the request up', { requestId: newId }, error instanceof Error ? error.message : String(error));
      }
    });
    return { requestId: newId };
  } catch {
    return { error: 'error' };
  }
}

/**
 * Requests publication of the draft version the editor last saw (`expectedDraftVersion`, the
 * autosave's version). A draft that moved on is `version_conflict` here or `superseded` at the
 * worker (review focus 3).
 */
export async function requestPublishAction(entryIdArg: string, expectedDraftVersion: number): Promise<PublishActionResult> {
  const args = z.object({ id: entryId, version: draftVersion }).safeParse({ id: entryIdArg, version: expectedDraftVersion });
  if (!args.success) return { error: 'invalid' };
  return request(args.data.id, (client, entry) =>
    client.rpc('request_publish', { p_entry_id: entry, p_expected_draft_version: args.data.version }),
  );
}

/**
 * Requests withdrawal of the entry from the tenant's sites (§6.2: never refused because of
 * references). An entry that is not published, with no publish in flight, is `not_published` (M5-01).
 */
export async function requestUnpublishAction(entryIdArg: string): Promise<PublishActionResult> {
  const args = entryId.safeParse(entryIdArg);
  if (!args.success) return { error: 'invalid' };
  return request(args.data, (client, entry) => client.rpc('request_unpublish', { p_entry_id: entry }));
}

/**
 * Asks for what is published of the entry to be delivered again and proven („Reyna aftur“ at the site
 * line; decision 107.4, `api.request_redeliver` in 20261220170200_send_again.sql): no revision, no new
 * publication time. `publishedVersion` is the draft version that is published as the editor last read
 * it; another is `version_conflict`. The database refuses it while the switch `send_again` is off for
 * the tenant, while any request of the entry is undecided (or was decided within five seconds), and for
 * an entry that is not published. Every refusal but a lost session and an inactive tenant reads as the
 * request not sent ('error'): the controls say „Ekki tókst að senda beiðnina“ and change nothing.
 */
export async function requestRedeliverAction(entryIdArg: string, publishedVersion: number): Promise<PublishActionResult> {
  const args = z.object({ id: entryId, version: draftVersion }).safeParse({ id: entryIdArg, version: publishedVersion });
  if (!args.success) return { error: 'invalid' };
  return request(
    args.data.id,
    (client, entry) => client.rpc('request_redeliver', { p_entry_id: entry, p_expected_draft_version: args.data.version }),
    (error, status) => (error.code === 'P0001' && error.message === 'tenant_inactive' ? 'tenant_inactive' : authOrError({ error, status })),
  );
}

/**
 * The entry's address on its site, read again („Opna á vef“, „Afrita slóð“) once the page has seen its
 * first publish, which locks the slug: by the type's path and the slug as it is now, with the editor's
 * own session (the entry through `api.entry_list` and an active tenant of theirs, `loadEntryContext`;
 * the site through `api.tenant_sites`). Null for anything else, a failure included: the page keeps the
 * address it has, or the site.
 */
export async function entrySiteLinkAction(entryIdArg: string): Promise<string | null> {
  const args = entryId.safeParse(entryIdArg);
  if (!args.success) return null;
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return null;
    const context = await loadEntryContext(client, args.data);
    if (!context) return null;
    return entrySiteLink(await readSiteBase(client, context.tenantId), context.tenantSlug, context.type.name, { id: context.entryId, slug: context.slug });
  } catch {
    return null;
  }
}
