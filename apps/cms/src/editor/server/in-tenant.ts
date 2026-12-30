import 'server-only';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { isActive, resolveTenant, type MyTenant } from '@/lib/tenant';
import { hasSession } from './entry-context';

/** The failures every action of a tenant's page shares. */
export type TenantFailure = { ok: false; code: 'invalid' | 'auth' | 'error' };

/**
 * `work` for the active tenant of a slug, with the caller's own session: the tenant only through
 * `api.my_tenants` (`resolveTenant`), so one the caller is no member of is `invalid`, as one there isn't.
 * Whatever `work` throws is the generic `error`, and nothing of it reaches the browser.
 */
export async function inTenant<T>(slug: string, work: (client: SupabaseClient, tenant: MyTenant) => Promise<T>): Promise<T | TenantFailure> {
  try {
    const client = await createEditorClient();
    if (!(await hasSession(client))) return { ok: false, code: 'auth' };
    const tenant = await resolveTenant(client, slug);
    return tenant && isActive(tenant) ? await work(client, tenant) : { ok: false, code: 'invalid' };
  } catch {
    return { ok: false, code: 'error' };
  }
}
