// An entry's editor URL, `/t/<tenant>/<type>/<key>` (Einar, 2026-11-16). The key is the entry's
// slug when the entry has been published and is not archived: the database locks a slug at first
// publish (entries_lock_slug) and keeps it unique among a type's live entries
// (entries_tenant_type_slug_key), so that address never changes and names one entry. Any other
// entry (a draft, an archived entry, one without a slug) is addressed by its id. Both forms are
// read back by editor/server/entry-ref.ts; everything past the URL works with the id.

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a URL key is an entry's id. A slug of that shape is never used as an address. */
export const isEntryId = (key: string): boolean => ID.test(key);

/** What an entry's address is made from. Without the slug's state, the address is the id. */
export type EntryAddress = { id: string; slug?: string | null; first_published_at?: string | null; archived_at?: string | null };

/** The last segment of an entry's editor URL: its locked slug for a live entry, else its id. */
export function entryKey(e: EntryAddress): string {
  return e.slug && e.first_published_at && !e.archived_at && !isEntryId(e.slug) ? e.slug : e.id;
}

/** An entry's editor URL. */
export function entryHref(tenantSlug: string, type: string, e: EntryAddress): string {
  return `/t/${encodeURIComponent(tenantSlug)}/${encodeURIComponent(type)}/${encodeURIComponent(entryKey(e))}`;
}

/**
 * The id an entry's row in its list carries, so the way back from the entry (`#e-<id>`) opens the
 * list at it (ReturnMark, docs/design/editor-craft.md section 3).
 */
export const entryRowId = (id: string): string => `e-${id}`;

/** What an entry's address on the site is made from (the module's `SiteIntegration.path`). */
export type SitePage = { id: string; type: string; slug: string | null; sort_at: string | null; status: string; archived_at: string | null };

/**
 * An entry's address on the site, for "Afrita slóð" (RowActions): the site's base URL and the
 * type's own path for the entry, when the entry is on the site (published, or published with
 * changes not yet published) and the path is a root-relative path on that site. Otherwise null:
 * a type with no page of its own, an entry not on the site, a site with no usable URL.
 */
export function entrySiteUrl(siteUrl: string | null, path: ((e: { id: string; type: string; slug: string | null; sortAt: string | null }) => string) | undefined, e: SitePage): string | null {
  if (!siteUrl || !path || e.archived_at || (e.status !== 'published' && e.status !== 'changed')) return null;
  try {
    const own = path({ id: e.id, type: e.type, slug: e.slug, sortAt: e.sort_at });
    if (!own.startsWith('/') || own.startsWith('//')) return null;
    const base = new URL(siteUrl);
    const url = new URL(own, base);
    return url.origin === base.origin ? url.toString() : null;
  } catch {
    return null;
  }
}
