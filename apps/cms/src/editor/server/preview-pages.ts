import 'server-only';
import { isManuallyOrdered, isSingleton, type ContentType, type SiteEntry } from '@litljomi/cms-schema';
import { previewPages } from '@/lib/preview-pages';
import { isoOrNull } from '@/lib/release-view';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule } from '@/modules/registry';

type Row = Pick<SiteEntry, 'id' | 'slug' | 'sortAt'>;

/** The Data API answers at most this many rows at once (`max_rows`). */
const ROWS = 1000;
/** A type with more published entries than this has its pages computed from the first of them. */
const MAX_READS = 10;

/**
 * The type's published entries in the order the next release has them, under the editor's session (RLS):
 * by hand, `order_position` and then id; else by id, and each with its published revision's own date
 * (`api.revision_list`), which a changed draft's may not be. The caller's `releaseView` puts them by date.
 */
async function publishedEntries(client: SupabaseClient, tenantId: string, type: ContentType): Promise<Row[]> {
  const rows: Row[] = [];
  for (let n = 0; n < MAX_READS; n++) {
    const { data, error } = isManuallyOrdered(type)
      ? await client.from('entry_list').select('id, slug').eq('tenant_id', tenantId).eq('type', type.name).in('status', ['published', 'changed']).order('order_position').order('id').range(n * ROWS, (n + 1) * ROWS - 1)
      : await client.from('revision_list').select('id:entry_id, slug, sort_at').eq('tenant_id', tenantId).eq('type', type.name).eq('is_published', true).is('archived_at', null).order('entry_id').range(n * ROWS, (n + 1) * ROWS - 1);
    if (error) throw new Error(`published entries: ${error.code}`);
    const page = (data ?? []) as { id: string; slug: string | null; sort_at?: string | null }[];
    rows.push(...page.map((row) => ({ id: row.id, slug: row.slug, sortAt: isoOrNull(row.sort_at ?? null) })));
    if (page.length < ROWS) break;
  }
  return rows;
}

/**
 * The pages of the site the entry's preview shows it on beside the one „Forskoða“ opens, for the menu
 * there: what the token route accepts, but for a publish that is not delivered yet, which the route's
 * refusal then puts right. `data` is the saved draft, whose date places it. A type with one entry stands
 * alone, so nothing is read for it. Null when the read fails: „Forskoða“ works without them, and a form
 * that is open keeps those it has.
 */
export async function pagesBeside(client: SupabaseClient, tenant: { id: string; slug: string }, type: ContentType, entry: { id: string; slug: string | null; data: unknown }): Promise<string[] | null> {
  const module = getModule(tenant.slug);
  if (!module || !Object.hasOwn(module.site, type.name)) return [];
  try {
    const published = isSingleton(module, type.name) ? [] : await publishedEntries(client, tenant.id, type);
    const place = { id: entry.id, type: type.name, slug: entry.slug, sortAt: isoOrNull(type.queryColumns(entry.data).sortAt) };
    return previewPages(module, place, { entries: { [type.name]: published } }).slice(1);
  } catch (error) {
    console.error('[editor] the pages to preview could not be read:', error instanceof Error ? error.message : 'unknown error');
    return null;
  }
}

/** The field whose saved value places the entry among its type's (`orderBy`); undefined where its pages never change. */
export function placedBy(tenantSlug: string, type: ContentType): string | undefined {
  const module = getModule(tenantSlug);
  return module && Object.hasOwn(module.site, type.name) && !isSingleton(module, type.name) ? type.orderBy : undefined;
}
