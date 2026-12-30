import { z } from 'zod';
import { sessionUserId } from '@/editor/server/entry-context';
import { isEntryOf } from '@/editor/server/people';
import { answering, badRequest, readAnswer } from '@/editor/server/read-route';
import { fromOwnPage, isJson, readJson } from '@/editor/server/write-route';
import { createEditorClient } from '@/lib/supabase/server';
import { isActive, resolveTenant } from '@/lib/tenant';

// „I am here“ (PP-06, NV-07; decision 117): the one address through which a page of the editor notes its
// reader's own visit, and that they have an entry open. A route, because a page says it every 30 seconds beside
// whatever else it does (server actions wait for one another) and once more as it is left (`keepalive`).
//
//   { user }                              the visit goes on, or the next begins (`api.note_visit`)
//   { user, open: { id, version } }       an entry is open at this version (`api.open_entry`)
//   { user, close: id }                   it was left (`api.close_entry`)
//
// It answers `{ others: [account] }`: the accounts that have that entry open now, and none for the other two.
// Never a name or a time. **The entry stands in the body, never in the address,** and the page sends no referrer,
// so that no request log gets a trail of who had what open (117.3). None of it is logged here. It asks what the exit endpoint does (save-draft/route.ts):
// one of the CMS's own pages, JSON of this shape, a verified session of the user the page was opened for, and a
// tenant that is theirs and active. An entry
// to be noted as open is that tenant's; leaving one ends only the caller's own presence, whichever it names.
// `here` is a static segment, which no content type may be named (RESERVED_TYPE_NAMES).
export const dynamic = 'force-dynamic';

const user = z.uuid();
const message = z.union([
  z.strictObject({ user, open: z.strictObject({ id: z.uuid(), version: z.number().int().min(1).max(2_147_483_647) }) }),
  z.strictObject({ user, close: z.uuid() }),
  z.strictObject({ user }),
]);
const accounts = z.array(z.uuid());

export async function POST(request: Request, ctx: { params: Promise<{ tenant: string }> }): Promise<Response> {
  if (!fromOwnPage(request)) return readAnswer({ error: 'forbidden' }, 403);
  if (!isJson(request)) return badRequest();
  const body = await readJson(request);
  if (!body.ok) return body.why === 'too_large' ? readAnswer({ error: 'too_large' }, 413) : badRequest();
  const parsed = message.safeParse(body.value);
  if (!parsed.success) return badRequest();
  const said = parsed.data;
  return answering(async () => {
    const client = await createEditorClient();
    if ((await sessionUserId(client)) !== said.user) return readAnswer({ error: 'auth' }, 401);
    const tenant = await resolveTenant(client, (await ctx.params).tenant);
    if (!tenant || !isActive(tenant)) return readAnswer({ error: 'not_found' }, 404);
    if ('open' in said && !(await isEntryOf(client, tenant.id, said.open.id))) return readAnswer({ error: 'not_found' }, 404);
    const result =
      'open' in said
        ? await client.rpc('open_entry', { p_entry_id: said.open.id, p_version: said.open.version })
        : 'close' in said
          ? await client.rpc('close_entry', { p_entry_id: said.close })
          : await client.rpc('note_visit', { p_tenant_id: tenant.id });
    // Besides `not_found` (P0001), a membership that ended while this was asked: a key or a policy refuses the row.
    if (result.error) {
      // The code alone: a grant missing after a deploy would otherwise look like entries that are gone.
      if (result.error.code !== 'P0001') console.error('[here] refused:', result.error.code);
      return ['P0001', '23503', '42501'].includes(result.error.code) ? readAnswer({ error: 'not_found' }, 404) : readAnswer({ error: 'error' }, 500);
    }
    return readAnswer({ others: 'open' in said ? accounts.parse(result.data ?? []) : [] });
  });
}
