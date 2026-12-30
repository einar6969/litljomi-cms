// The pages of its site that an entry's preview may open (architecture §7.5; decision 117.8). Pure: the
// token route judges a page asked for by it, over the delivered release the preview shows, and the
// editor's server offers pages by it, over the published entries as the editor's session reads them
// (editor/server/preview-pages.ts). The two differ only while a publish is not delivered yet, and then
// the route's refusal carries the pages there are.
import type { ModuleManifest, SiteEntry } from '@litljomi/cms-schema';
import { safePreviewPath } from '@litljomi/cms-sdk';
import { manualTypes, releaseView, type ReleaseEntries } from './release-view';

/**
 * The address an entry without one has in its preview, and nowhere else: it is computed when it is
 * needed and never stored. No stored address can be the same, since the database refuses two hyphens
 * together in a slug (`entries.slug`), and the id tells one such entry from another.
 */
export const temporarySlug = (entryId: string): string => `forskodun--${entryId}`;

/** The slug an entry is previewed at: its own, or a temporary one for an entry whose own page needs one it hasn't got. */
export function previewSlug(module: Pick<ModuleManifest, 'site'>, entry: Pick<SiteEntry, 'id' | 'type' | 'slug'>): string | null {
  const integration = Object.hasOwn(module.site, entry.type) ? module.site[entry.type] : undefined;
  return entry.slug === null && integration?.path ? temporarySlug(entry.id) : entry.slug;
}

/** A type's published entries with the previewed one among them: in the place it has. One not
 * published yet stands first in a type put in order by hand, where a new entry goes (§5.1); elsewhere its date places it. */
export function withPreviewed<E extends { id: string }>(published: readonly E[], entry: E, byHand: boolean): E[] {
  const at = published.findIndex((e) => e.id === entry.id);
  if (at !== -1) return published.with(at, entry);
  return byHand ? [entry, ...published] : [...published, entry];
}

/**
 * The pages the module declares for the entry, the one „Forskoða“ opens first: its own page, then every
 * page its checks show it on in the preview, which is `release` with the entry in it as the draft has it
 * (its address and its place in the order). `release` is what the site has now, null when that is nothing.
 * Each is a path on the site itself (`safePreviewPath`), once. Empty for a type the site shows nowhere.
 */
export function previewPages(module: Pick<ModuleManifest, 'site' | 'types'>, entry: SiteEntry, release: ReleaseEntries | null): string[] {
  const integration = Object.hasOwn(module.site, entry.type) ? module.site[entry.type] : undefined;
  if (!integration) return [];
  const shown = { ...entry, slug: previewSlug(module, entry) };
  const pages: string[] = [];
  const add = (path: string) => {
    const safe = safePreviewPath(path);
    if (safe !== null && !pages.includes(safe)) pages.push(safe);
  };
  const manual = manualTypes(module);
  // A module's function that throws names no page.
  try {
    if (integration.path) add(integration.path(shown));
  } catch {
    // Its checks may still name the pages it shares.
  }
  try {
    const published = release?.entries ?? {};
    const previewed = { entries: { ...published, [entry.type]: withPreviewed(Object.hasOwn(published, entry.type) ? published[entry.type]! : [], shown, manual.has(entry.type)) } };
    for (const check of integration.checks(shown, releaseView(previewed, manual), null)) if (check.expect === 'present') add(check.path);
  } catch {
    // What was named before stands.
  }
  return pages;
}
