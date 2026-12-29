import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isActive, resolveTenant, type MyTenant } from '@/lib/tenant';
import { sessionUserId } from './entry-context';

// The editor's read routes under /t/<tenant>/ (asset previews, reference options): GET handlers the
// form's fields ask instead of server actions, which Next.js sends one at a time. Like an action,
// each is an endpoint any signed-in user can call with any address: it validates its query, uses
// only the editor's own session (`createEditorClient`; never the secret key) and lets RLS and
// Storage RLS decide. (account/publishers shares the answers here, but checks its caller in
// privileged/editors, which holds the secret key.) The proxy covers them as it covers pages, and is not the boundary.

/** A JSON answer of a read route: private to the editor and never stored. Carries no error text. */
export const readAnswer = (body: unknown, status = 200): Response => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

/** The answer to a query the route does not accept. */
export const badRequest = (): Response => readAnswer({ error: 'invalid' }, 400);

/**
 * Who is asking a read route, and for which tenant: the editor's client and user ID, once Supabase
 * Auth has verified the session (one `getUser`), and the tenant named by the address, resolved only through
 * `api.my_tenants` with that session. Otherwise the answer to send: 401 without a session; 404 for
 * a tenant that does not exist, that the editor is not a member of (the two are indistinguishable)
 * or that is suspended; 403 for a request another site started. A database error is thrown, with
 * its code only.
 */
export async function readRouteAccess(request: Request, slug: string): Promise<{ client: SupabaseClient; tenant: MyTenant; userId: string } | Response> {
  if (!fromThisOrigin(request)) return readAnswer({ error: 'forbidden' }, 403);
  const client = await createEditorClient();
  const userId = await sessionUserId(client);
  if (userId === null) return readAnswer({ error: 'auth' }, 401);
  const tenant = await resolveTenant(client, slug);
  if (!tenant || !isActive(tenant)) return readAnswer({ error: 'not_found' }, 404);
  return { client, tenant, userId };
}

/**
 * False for a request the browser says another origin started (`Sec-Fetch-Site`): a link, an image
 * or a navigation from elsewhere. The session cookies are SameSite=Lax, so such a GET could still
 * carry them on a top-level navigation or from a same-site page, and a preview can make and store
 * a thumbnail. The server actions these routes replace had Next.js's own origin check. A request
 * without the header (not a current browser) is let through: it reads nothing the session may not.
 */
export function fromThisOrigin(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  return site === null || site === 'same-origin';
}

/** Runs a read route's work; whatever it throws is answered 500, with no message. */
export async function answering(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch {
    return readAnswer({ error: 'error' }, 500);
  }
}
