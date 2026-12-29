import { z } from 'zod';
import { loadEntryContext, sessionUserId } from '@/editor/server/entry-context';
import { answering, badRequest, readAnswer } from '@/editor/server/read-route';
import { createDraftIn, entryTypeOf, saveDraftIn } from '@/editor/server/save-draft';
import { fromOwnPage, isJson, readJson } from '@/editor/server/write-route';
import { createEditorClient } from '@/lib/supabase/server';
import { isActive, resolveTenant } from '@/lib/tenant';

// The exit endpoint (WR-13; spec §5.5): the last save of a form whose tab is hidden or closed, in a request
// that outlives the page (`fetch` with `keepalive`, editor/exit-save.ts). It is a route because a server
// action's request does not. It carries only the top-level fields that changed since the version named; the
// server puts them into the draft it reads at that very version, and from there it is the autosave's own
// save (`saveDraftIn`): the same validation, the same version rule in the database.
//
//   { user, schemaVersion, entry: { id, expectedVersion, over? }, set: { field: value }, unset: [field] }
//
// or, from a form that has no entry yet, everything written in it, which makes the entry once for its key
// (`createDraftIn`, as the action's first save):
//
//   { user, schemaVersion, create: { type, key }, set: { field: value } }
//
// What it asks, in order: one of the CMS's own pages sent it (403); it is JSON (400), at most 64 KB (413) and
// of this shape (400); Supabase Auth verifies the session, and it is of the user the form was opened for (401);
// the tenant in the address is one the editor is a member of, and active, and the entry is in it, or the type is
// one of its module's that entries are made of (404: none of these is told from another). Only the editor's own session is used, never the secret key, and it is never
// refreshed here. Whatever was saved or refused then is a `SaveDraftResult` with 200. No error text. The proxy
// sends a request without a session to /login first; the client takes a redirect for a lost session.
// `save-draft` is a static segment, which no content type may be named (RESERVED_TYPE_NAMES).
export const dynamic = 'force-dynamic';

const version = z.number().int().min(1).max(2_147_483_647);
/** A field's name, as the database allows an object's key (§4.3). */
const field = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const MAX_FIELDS = 200;
const sender = { user: z.uuid(), schemaVersion: version, set: z.record(field, z.unknown()).refine((set) => Object.keys(set).length <= MAX_FIELDS) };
const changed = z.strictObject({ ...sender, entry: z.strictObject({ id: z.uuid(), expectedVersion: version, over: z.boolean().optional() }), unset: z.array(field).max(MAX_FIELDS) });
const written = z.strictObject({ ...sender, create: z.strictObject({ type: z.string().min(1).max(100), key: z.uuid() }) });

export async function POST(request: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  if (!fromOwnPage(request)) return readAnswer({ error: 'forbidden' }, 403);
  if (!isJson(request)) return badRequest();
  const body = await readJson(request);
  if (!body.ok) return body.why === 'too_large' ? readAnswer({ error: 'too_large' }, 413) : badRequest();
  const parsed = z.union([changed, written]).safeParse(body.value);
  if (!parsed.success) return badRequest();
  const message = parsed.data;
  const { user, schemaVersion, set } = message;
  return answering(async () => {
    const client = await createEditorClient();
    if ((await sessionUserId(client)) !== user) return readAnswer({ error: 'auth' }, 401);
    if ('create' in message) {
      const tenant = await resolveTenant(client, (await ctx.params).tenant);
      const type = entryTypeOf(tenant, message.create.type);
      if (!tenant || !type) return readAnswer({ error: 'not_found' }, 404);
      return readAnswer(await createDraftIn(client, tenant.id, type, { key: message.create.key, data: set, schemaVersion }));
    }
    const { entry, unset } = message;
    const [tenant, context] = await Promise.all([resolveTenant(client, (await ctx.params).tenant), loadEntryContext(client, entry.id)]);
    if (!tenant || !isActive(tenant) || context?.tenantId !== tenant.id) return readAnswer({ error: 'not_found' }, 404);
    return readAnswer(await saveDraftIn(client, context, { entry, change: { set, unset }, schemaVersion }));
  });
}
