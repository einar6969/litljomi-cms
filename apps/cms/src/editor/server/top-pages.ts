import 'server-only';
import type { ModuleManifest } from '@litljomi/cms-schema';
import { entryHref } from '@/editor/entry-url';
import { singleName } from '@/editor/structure';
import type { AnalyticsResult, PageRow, Ranked } from '@/lib/analytics/range';
import type { SupabaseClient } from '@/lib/supabase/types';

/**
 * The start page's most visited pages (Einar, 2026-12-18): Umami's page addresses, each matched to
 * the published entry whose address on the site it is, by the module's own `site.<type>.path`. A
 * match is made against what is published, never a draft: the slug (locked once published, decision
 * 81), and the revision's own `sort_at` and title (`api.revision_list`, the published revision). An
 * address that matches no entry is shown as it is; `/` is the site's front page. A single page goes by its
 * label (`singleName`).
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

/**
 * The published entry at each of the addresses (already normalized), by the address the module writes
 * for it: one read of the published revisions of the module's pathed types that have the addresses'
 * candidate slugs, or no slug. None when there are no addresses or the module writes no entry's
 * address. A failed read, or one that throws, matches nothing.
 */
async function publishedAt(client: SupabaseClient, { tenantId, module }: { tenantId: string; module: ModuleManifest }, paths: readonly string[]): Promise<Map<string, PublishedRow>> {
  const byPath = new Map<string, PublishedRow>();
  const pathed = Object.entries(module.site).filter(([, site]) => typeof site.path === 'function');
  const types = pathed.map(([type]) => type);
  const slugs = [...new Set(paths.map((path) => slugCandidate(path)).filter((s): s is string => s !== null))];
  if (paths.length === 0 || types.length === 0) return byPath;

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
  for (const row of rows) {
    const path = module.site[row.type]?.path;
    if (!path) continue;
    try {
      byPath.set(normalizePath(path({ id: row.entry_id, type: row.type, slug: row.slug, sortAt: row.sort_at })), row);
    } catch {
      // A module that can't write the address of this entry matches nothing.
    }
  }
  return byPath;
}

export async function resolveTopPages(
  client: SupabaseClient,
  { tenantId, tenantSlug, module, mediaPathOf, limit = 5 }: { tenantId: string; tenantSlug: string; module: ModuleManifest; mediaPathOf: (type: string) => string | null; limit?: number },
  pages: readonly Ranked[],
): Promise<TopPage[]> {
  const top = pages.slice(0, limit).map((p) => ({ path: normalizePath(p.name), visitors: p.visitors }));
  const byPath = await publishedAt(client, { tenantId, module }, top.map((p) => p.path));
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
          title: singleName(module.structure, row.type) ?? row.title,
          // Published (is_published) and not in the trash: the address by its locked slug. Any
          // non-empty first_published_at says "published" to entryKey.
          href: entryHref(tenantSlug, row.type, { id: row.entry_id, slug: row.slug, first_published_at: 'published', archived_at: null }),
          thumb: thumbs.get(row.entry_id) ?? null,
          pictured: mediaPathOf(row.type) !== null,
        }
      : null,
  }));
}

/**
 * „Tölfræði“'s pages by title (ST-05): each of Umami's addresses with the title of the published entry
 * whose address on the site it is, matched as the start page's are (above), from what is published and
 * never a draft. Every row stays, with its own address and figure, in Umami's order: two addresses that
 * are one entry's are two rows of one title, never one row, since a figure is an address's distinct
 * visitors and two of them do not add up. An address that is no entry's, an entry whose published title
 * is empty, and every address when the read fails, stay as they are. One read (no pictures), under the
 * editor's session and scoped to the tenant; none without pages or for a module that writes no address.
 */
export async function titlePages(client: SupabaseClient, { tenantId, module }: { tenantId: string; module: ModuleManifest }, pages: readonly Ranked[]): Promise<PageRow[]> {
  const rows = pages.map(({ name, visitors }) => ({ name, visitors }));
  const byPath = await publishedAt(client, { tenantId, module }, [...new Set(rows.map((row) => normalizePath(row.name)))]);
  return rows.map((row) => {
    const entry = byPath.get(normalizePath(row.name));
    const title = entry && (singleName(module.structure, entry.type) ?? entry.title?.trim());
    return title ? { ...row, title } : row;
  });
}

/**
 * One period's figures with its pages titled, for the analytics page and its route alike. A period
 * without figures is passed on as it is. It never rejects and never fails the period: whatever goes
 * wrong in the match, the figures come through with their addresses. `module` undefined: a tenant
 * without a module has no titles to give.
 */
export async function withPageTitles(client: SupabaseClient, { tenantId, module }: { tenantId: string; module: ModuleManifest | undefined }, result: AnalyticsResult): Promise<AnalyticsResult> {
  if (result.status !== 'ok' || !module || !Array.isArray(result.data.pages) || result.data.pages.length === 0) return result;
  try {
    return { status: 'ok', data: { ...result.data, pages: await titlePages(client, { tenantId, module }, result.data.pages) } };
  } catch {
    return result;
  }
}
