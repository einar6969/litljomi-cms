import 'server-only';
import { entrySiteUrl } from '@/editor/entry-url';
import { usableSiteUrl } from '@/editor/overview';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule } from '@/modules/registry';

/** The tenant's first active site's address, as the list reads it, with the editor's own session; null without one. */
export async function readSiteBase(client: SupabaseClient, tenantId: string): Promise<string | null> {
  const { data } = await client.from('tenant_sites').select('base_url').eq('tenant_id', tenantId).eq('active', true).order('base_url').limit(1);
  return usableSiteUrl(((data ?? []) as { base_url: string }[])[0]?.base_url ?? '');
}

/**
 * Where an entry is on its site, by its type's path and its slug as it is now, whatever its status: a
 * draft has an address it will have once published (its slug follows its title until then, decision 81).
 * „Afrita slóð“ offers it only while the entry is published, and „Opna á vef“ only when nothing waits.
 * Null for a type with no page of its own, or a site with no usable address.
 */
export function entrySiteLink(siteBase: string | null, tenantSlug: string, type: string, entry: { id: string; slug: string | null }): string | null {
  return entrySiteUrl(siteBase, getModule(tenantSlug)?.site[type]?.path, { id: entry.id, type, slug: entry.slug, sort_at: null, status: 'published', archived_at: null });
}
