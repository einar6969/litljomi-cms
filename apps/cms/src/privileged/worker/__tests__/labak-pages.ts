// The LABAK site's paginated /frettir (the site's commit 14f6cc6, 2026-11-23), for the fake LABAK
// sites of the integration tests: newest day first (an undated article last), ties in the release's
// order, twelve a page; page 1 at /frettir, page n at /frettir/sida/<n>. The site's same-day order
// for its imported Joomla pairs does not arise in the test tenant's data. Mirrored here rather than
// imported from modules/labak: core code imports no module (the lint boundary).
import type { BundleEntry } from '@litljomi/cms-sdk';

const PAGE_SIZE = 12;
const DAY = /^\d{4}-\d{2}-\d{2}/;
const dayOf = (e: BundleEntry): string => (e.sortAt !== null && DAY.test(e.sortAt) ? e.sortAt.slice(0, 10) : '');

/** The page of /frettir that lists the entry `id`; null when none does. */
export function labakNewsPageOf(entries: BundleEntry[], id: string): string | null {
  for (let page = 1; ; page++) {
    const path = page === 1 ? '/frettir' : `/frettir/sida/${page}`;
    const listed = labakNewsPage(entries, path);
    if (listed === null) return null;
    if (listed.some((e) => e.id === id)) return path;
  }
}

/** The entries the LABAK site lists on `path`, in its order; null when `path` is no page of /frettir. */
export function labakNewsPage<T extends BundleEntry>(entries: T[], path: string): T[] | null {
  const ordered = [...entries].sort((a, b) => (dayOf(a) === dayOf(b) ? 0 : dayOf(a) < dayOf(b) ? 1 : -1));
  const pages = Math.max(1, Math.ceil(ordered.length / PAGE_SIZE));
  for (let page = 1; page <= pages; page++) {
    if ((page === 1 ? '/frettir' : `/frettir/sida/${page}`) === path) return ordered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  }
  return null;
}
