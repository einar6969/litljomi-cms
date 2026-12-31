import 'server-only';
import type { SupabaseClient } from '@/lib/supabase/types';
import { loadShared, type Shared } from '../shared-preview';
import { featureEnabled } from './feature-switch';

/**
 * Whether an entry's preview can be shared: the switch is on, and the tenant has a site with a preview address.
 * What the session can read says no more than that; making the link asks all that „Forskoða“ asks. A read
 * that fails is no.
 */
export async function sharesPreview(client: SupabaseClient, tenantId: string): Promise<boolean> {
  if (!(await featureEnabled(client, 'shared_preview', tenantId))) return false;
  const { data } = await client.from('tenant_sites').select('id').eq('tenant_id', tenantId).eq('active', true).not('preview_url', 'is', null).limit(1);
  return (data ?? []).length > 0;
}

/** What of the entry has been shared; 'unread' when it could not be read, which the page says. Undefined where nothing can be. */
export async function readShared(client: SupabaseClient, tenantId: string, entryId: string): Promise<{ offered: boolean; shared?: Shared | 'unread' }> {
  if (!(await sharesPreview(client, tenantId))) return { offered: false };
  try {
    return { offered: true, shared: await loadShared(client, tenantId, entryId) };
  } catch (error) {
    console.error('[editor] the shared preview could not be read:', error instanceof Error ? error.message : 'unknown error');
    return { offered: true, shared: 'unread' };
  }
}
