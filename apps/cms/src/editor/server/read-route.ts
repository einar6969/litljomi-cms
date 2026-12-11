import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isActive, resolveTenant, type MyTenant } from '@/lib/tenant';
import { hasSession } from './entry-context';

// The editor's read routes under /t/<tenant>/ (asset previews, reference options): GET handlers the
// form's fields ask instead of server actions, which Next.js sends one at a time. Like an action,
// each is an endpoint any signed-in user can call with any address: it validates its query, uses
// only the editor's own session (`createEditorClient`; never the secret key) and lets RLS and
// Storage RLS decide. The proxy covers them as it covers pages, and is not the boundary.

/** A JSON answer of a read route: private to the editor and never stored. Carries no error text. */
export const readAnswer = (body: unknown, status = 200): Response => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

/** The answer to a query the route does not accept. */
export const badRequest = (): Response => readAnswer({ error: 'invalid' }, 400);

/**
 * Who is asking a read route, and for which tenant: the editor's client, once Supabase Auth has
 * verified its session (one `getUser`), and the tenant named by the address, resolved only through
 * `api.my_tenants` with that session. Otherwise the answer to send: 401 without a session; 404 for
 * a tenant that does not exist, that the editor is not a member of (the two are indistinguishable)
 * or that is suspended. A database error is thrown, with its code only.
 */
export async function readRouteAccess(slug: string): Promise<{ client: SupabaseClient; tenant: MyTenant } | Response> {
  const client = await createEditorClient();
  if (!(await hasSession(client))) return readAnswer({ error: 'auth' }, 401);
  const tenant = await resolveTenant(client, slug);
  if (!tenant || !isActive(tenant)) return readAnswer({ error: 'not_found' }, 404);
  return { client, tenant };
}

/** Runs a read route's work; whatever it throws is answered 500, with no message. */
export async function answering(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch {
    return readAnswer({ error: 'error' }, 500);
  }
}
