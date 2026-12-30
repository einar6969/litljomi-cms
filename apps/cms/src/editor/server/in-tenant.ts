import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isActive, resolveTenant, type MyTenant } from '@/lib/tenant';
import { sessionUserId } from './entry-context';

/** The failures every action of a tenant's page shares. */
export type TenantFailure = { ok: false; code: 'invalid' | 'auth' | 'error' };

/**
 * `work` for the active tenant of a slug, with the caller's own session: the tenant only through
 * `api.my_tenants` (`resolveTenant`), so one the caller is no member of is `invalid`, as one there isn't.
 * `userId`: whom the page was opened for, where what is written carries a name; with somebody else signed in
 * by now it is `auth`, before anything is read or written, as a draft's save is.
 * Whatever `work` throws is the generic `error`, and nothing of it reaches the browser.
 */
export async function inTenant<T>(slug: string, userId: string | null, work: (client: SupabaseClient, tenant: MyTenant) => Promise<T>): Promise<T | TenantFailure> {
  try {
    const client = await createEditorClient();
    const user = await sessionUserId(client);
    if (user === null || (userId !== null && user !== userId)) return { ok: false, code: 'auth' };
    const tenant = await resolveTenant(client, slug);
    return tenant && isActive(tenant) ? await work(client, tenant) : { ok: false, code: 'invalid' };
  } catch {
    return { ok: false, code: 'error' };
  }
}
