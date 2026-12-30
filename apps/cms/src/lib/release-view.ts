// A release as a module's site functions are given it (`ReleaseView`; spec §7.1). Neutral and pure: the
// live check, the preview token route and the editor's page all order a release by this one function, so
// they place an entry on the same pages of the site.
import { isManuallyOrdered, type ModuleManifest, type ReleaseView, type SiteEntry } from '@litljomi/cms-schema';
import type { BundleEntry } from '@litljomi/cms-sdk';

/** What a module's checks can see of a release: its entries' ids, slugs and sortAt, per type, in the release's order. A bundle is one. */
export type ReleaseEntries = { entries: Record<string, ReadonlyArray<Pick<BundleEntry, 'id' | 'slug' | 'sortAt'>>> };

/**
 * A bundle as the module's `checks` see it: each type's entries by sortAt descending, except a
 * manually ordered type's (`manual`, A12), which keep the bundle's order: the editors' order, as
 * the build wrote it (§7.2).
 */
export function releaseView(bundle: ReleaseEntries | null, manual: ReadonlySet<string> = new Set()): ReleaseView {
  return {
    entries(type: string): SiteEntry[] {
      const list = bundle && Object.hasOwn(bundle.entries, type) ? (bundle.entries[type] ?? []) : [];
      const entries = list.map((e) => siteEntry(type, e));
      if (manual.has(type)) return entries;
      return entries.sort((a, b) => (a.sortAt === b.sortAt ? 0 : a.sortAt === null ? 1 : b.sortAt === null ? -1 : a.sortAt < b.sortAt ? 1 : -1));
    },
  };
}

/** The names of the module's manually ordered types (A12). */
export const manualTypes = (module: Pick<ModuleManifest, 'types'>): ReadonlySet<string> =>
  new Set(module.types.filter((t) => isManuallyOrdered(t)).map((t) => t.name));

export const siteEntry = (type: string, e: Pick<BundleEntry, 'id' | 'slug' | 'sortAt'>): SiteEntry => ({ id: e.id, type, slug: e.slug, sortAt: e.sortAt });

/** A database's `sort_at` as a release has it (an ISO string, so that they compare), or null. */
export function isoOrNull(s: string | null): string | null {
  if (s === null) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
