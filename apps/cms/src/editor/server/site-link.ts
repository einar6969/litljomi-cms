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

/** The reference-options route reads at most this many types at once (its `typesShape`). */
const MAX_LINKABLE_TYPES = 20;

/**
 * The tenant's content types whose entries have a page of their own on the site, in the order of
 * the module's site integrations: those with a `path`, which is what `entrySiteLink` goes by. They are
 * the types a link in a text may lead to (WR-02). A link to an entry of any other type (a single
 * page shown on a shared one, a staff list) would be published, and the build would find no path
 * for it and take the link off the words (`projectRichText`), with nothing said.
 */
export function linkableTypes(tenantSlug: string): string[] {
  return Object.entries(getModule(tenantSlug)?.site ?? {})
    .filter(([, integration]) => typeof integration.path === 'function')
    .map(([type]) => type)
    .slice(0, MAX_LINKABLE_TYPES);
}

/**
 * Where an entry is on its site, by its type's path and its slug as it is now, whatever its status: a
 * draft has an address it will have once published (until then its slug follows its title, decision 81, or was chosen, 122.6).
 * „Afrita slóð“ offers it only while the entry is published, and „Opna á vef“ only when nothing waits.
 * Null for a type with no page of its own, or a site with no usable address.
 */
export function entrySiteLink(siteBase: string | null, tenantSlug: string, type: string, entry: { id: string; slug: string | null }): string | null {
  return entrySiteUrl(siteBase, getModule(tenantSlug)?.site[type]?.path, { id: entry.id, type, slug: entry.slug, sort_at: null, status: 'published', archived_at: null });
}
