import 'server-only';
import { cache } from 'react';
import { usableSiteUrl } from '@/editor/overview';
import { createEditorClient } from '@/lib/supabase/server';

/**
 * The address of the tenant's website: its first active site, as „Afrita slóð“ reads it, with the
 * editor's own session. Null without a usable address, and after a failed read, which says nothing.
 * Read once a request: the sidebar and the account page both show it.
 */
export const tenantSiteUrl = cache(async (tenantId: string): Promise<string | null> => {
  const client = await createEditorClient();
  const { data } = await client.from('tenant_sites').select('base_url').eq('tenant_id', tenantId).eq('active', true).order('base_url').limit(1);
  return usableSiteUrl(((data ?? []) as { base_url: string }[])[0]?.base_url ?? '');
});
