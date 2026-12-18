import 'server-only';
import type { ModuleManifest } from '@litljomi/cms-schema';
import { entryHref } from '@/editor/entry-url';
import type { Ranked } from '@/lib/analytics/range';
import type { SupabaseClient } from '@/lib/supabase/types';

/**
 * The start page's most visited pages (Einar, 2026-12-18): Umami's page addresses, each matched to
 * the published entry whose address on the site it is, by the module's own `site.<type>.path`. A
 * match is made against what is published, never a draft: the slug (locked once published, decision
 * 81), and the revision's own `sort_at` and title (`api.revision_list`, the published revision). An
 * address that matches no entry is shown as it is; `/` is the site's front page.
 *
 * An entry without a slug (a single page, whose module gives it a `path` of its own) is matched by
 * the address its module writes for it.
 *
 * Reads, under the editor's session and scoped to the tenant: none when the module writes no
 * entry's address, else one for the published revisions of its types that have those slugs or no
 * slug, and one for the matched entries' pictures when their types have one. Each failure leaves the addresses as
 * they are.
 */
export type TopPage = {
  path: string;
  visitors: number;
  /** The published entry at this address, when there is one. */
  entry: { id: string; title: string | null; href: string; thumb: string | null; pictured: boolean } | null;
};

type PublishedRow = { entry_id: string; title: string | null; sort_at: string | null; type: string; slug: string | null };
type MediaRef = { entry_id: string; asset_id: string; type: string; path: string };

/** An address as the site's paths are written: no query or fragment, no trailing slash but the root's. */
export function normalizePath(raw: string): string {
  const bare = raw.split(/[?#]/)[0] ?? '';
  let path: string;
  try {
    path = decodeURI(bare);
  } catch {
    path = bare;
  }
  if (!path.startsWith('/')) path = `/${path}`;
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The slug an address may end in: its last segment, when it has the shape of a slug. */
export function slugCandidate(path: string): string | null {
  const last = path.split('/').filter(Boolean).at(-1);
  return last && SLUG.test(last) ? last : null;
}

export async function resolveTopPages(
  client: SupabaseClient,
  { tenantId, tenantSlug, module, mediaPathOf, limit = 5 }: { tenantId: string; tenantSlug: string; module: ModuleManifest; mediaPathOf: (type: string) => string | null; limit?: number },
  pages: readonly Ranked[],
): Promise<TopPage[]> {
  const top = pages.slice(0, limit).map((p) => ({ path: normalizePath(p.name), visitors: p.visitors }));
  const pathed = Object.entries(module.site).filter(([, site]) => typeof site.path === 'function');
  const types = pathed.map(([type]) => type);
  const slugs = [...new Set(top.map((p) => slugCandidate(p.path)).filter((s): s is string => s !== null))];
  if (top.length === 0 || types.length === 0) return top.map((p) => ({ ...p, entry: null }));

  let rows: PublishedRow[] = [];
  try {
    const { data, error } = await client
      .from('revision_list')
      .select('entry_id, title, sort_at, type, slug')
      .eq('tenant_id', tenantId)
      .eq('is_published', true)
      .is('archived_at', null)
      .in('type', types)
      // Slugs and type names are kebab-case (SLUG, defineModule), so they need no quoting here.
      .or(slugs.length > 0 ? `slug.in.(${slugs.join(',')}),slug.is.null` : 'slug.is.null')
      .limit(50);
    if (!error) rows = (data ?? []) as PublishedRow[];
  } catch {
    rows = [];
  }

  // The address each published entry has on the site, as its module writes it.
  const byPath = new Map<string, PublishedRow>();
  for (const row of rows) {
    const path = module.site[row.type]?.path;
    if (!path) continue;
    try {
      byPath.set(normalizePath(path({ id: row.entry_id, type: row.type, slug: row.slug, sortAt: row.sort_at })), row);
    } catch {
      // A module that can't write the address of this entry matches nothing.
    }
  }
  const matched = top.map((p) => ({ ...p, row: byPath.get(p.path) ?? null }));

  const pictured = matched.filter((p) => p.row && mediaPathOf(p.row.type) !== null).map((p) => p.row!.entry_id);
  const thumbs = new Map<string, string>();
  if (pictured.length > 0) {
    try {
      const { data, error } = await client
        .from('draft_asset_refs')
        .select('entry_id, asset_id, type, path')
        .eq('tenant_id', tenantId)
        .in('entry_id', pictured)
        .order('asset_id');
      for (const ref of error ? [] : ((data ?? []) as MediaRef[])) {
        if (!thumbs.has(ref.entry_id) && ref.path === mediaPathOf(ref.type)) thumbs.set(ref.entry_id, ref.asset_id);
      }
    } catch {
      // A picture is decoration: the rows stay, without one.
    }
  }

  return matched.map(({ row, ...p }) => ({
    ...p,
    entry: row
      ? {
          id: row.entry_id,
          title: row.title,
          // Published (is_published) and not in the trash: the address by its locked slug. Any
          // non-empty first_published_at says "published" to entryKey.
          href: entryHref(tenantSlug, row.type, { id: row.entry_id, slug: row.slug, first_published_at: 'published', archived_at: null }),
          thumb: thumbs.get(row.entry_id) ?? null,
          pictured: mediaPathOf(row.type) !== null,
        }
      : null,
  }));
}
