// The proof of a type's manual order (decision 107; spec §7.4; docs/plans/publishing-architecture.md,
// section 3.1). A module declares, for a manually ordered type, the pages that list it and the exact
// sequence of entry ids each must show (`ordered`, packages/schema/src/module.ts). A page passes only
// when all of this holds:
//
//   1. it answers 200 and the marker scan reached its end;
//   2. every entry marker on it is of an entry the release holds (one it does not hold at all means
//      that the page was built from another release);
//   3. of those, only the markers of the type's entries are read, in document order, and repeats of one
//      id directly after each other count once; the same id anywhere else twice is ambiguous;
//   4. the resulting sequence is exactly the declared one: a missing entry, an extra one or another
//      order fails.
//
// What this proves is document order. That a visitor sees the same order is the module's assertion.
import { isManuallyOrdered, type ModuleManifest, type OrderedPage } from '@litljomi/cms-schema';
import { scanEntryMarkers, type Bundle } from '@litljomi/cms-sdk';
import { DEFAULT_POLL_MS, DEFAULT_TIMEOUT_MS, MAX_PAGE_BYTES, NOT_MADE, createPageFetcher, isSitePath, type FetchedPage, type LiveCheckFailure, type PageFetcher } from './live-check';
import { manualTypes, releaseView } from './live-targets';

/** The entries of the type, and every entry, in the release the page should show. */
export type OrderRelease = { ofType: ReadonlySet<string>; inRelease: ReadonlySet<string> };

/** Whether one fetched page shows exactly `ids` (see the top of this file), and why not. */
export function checkOrder(page: FetchedPage, ids: readonly string[], release: OrderRelease): { pass: boolean; reason: string } {
  const fail = (reason: string) => ({ pass: false, reason });
  if (page.error) return fail(page.error);
  if (page.status !== 200) return fail(`status ${page.status}`);
  const scanned = scanEntryMarkers(page.body ?? '');
  if (!scanned.complete) return fail('scan_incomplete');
  if (scanned.ids.some((id) => !release.inRelease.has(id))) return fail('unknown_entry');
  const shown = scanned.ids.filter((id) => release.ofType.has(id)).filter((id, i, all) => id !== all[i - 1]);
  const found = new Set(shown);
  const declared = new Set(ids);
  if (found.size !== shown.length) return fail('entry_repeated');
  if (ids.some((id) => !found.has(id))) return fail('entry_missing');
  if (shown.some((id) => !declared.has(id))) return fail('entry_extra');
  return shown.length === ids.length && shown.every((id, i) => id === ids[i]) ? { pass: true, reason: '' } : fail('order_differs');
}

/**
 * The sequences the module declares for `type` in the release of `bundle`; null when it declares no
 * ordered page for it, or the type is not ordered by hand. Throws what the module throws.
 */
export function declaredOrder(module: ModuleManifest, type: string, bundle: Bundle): OrderedPage[] | null {
  const ordered = Object.hasOwn(module.site, type) ? module.site[type]?.ordered : undefined;
  const contentType = module.types.find((t) => t.name === type);
  if (!ordered || !contentType || !isManuallyOrdered(contentType)) return null;
  return ordered(releaseView(bundle, manualTypes(module))).map(({ path, ids }) => ({ path, ids: [...ids] }));
}

/** The same pages with the same sequences, in the same order. */
export const samePages = (a: readonly OrderedPage[], b: readonly OrderedPage[]): boolean => canonical(a) === canonical(b);
const canonical = (pages: readonly OrderedPage[]) => JSON.stringify(pages.map(({ path, ids }) => [path, ids]));

/**
 * Every type the module declares ordered pages for, with the sequences it declares for the release of
 * `bundle`. The database opens a proof where a site's holds other sequences, or there is none: so a
 * move, an entry of the type added or withdrawn, and a module that starts to declare a page are all
 * the same to it. `pages` is null for a type whose declaration throws, which is logged: that order
 * can't be proven, and the release doesn't count as opened.
 */
export function declaredOrders(module: ModuleManifest, bundle: Bundle): Array<{ type: string; pages: OrderedPage[] | null }> {
  return module.types.flatMap(({ name }): Array<{ type: string; pages: OrderedPage[] | null }> => {
    try {
      const pages = declaredOrder(module, name, bundle);
      return pages === null ? [] : [{ type: name, pages }];
    } catch (error) {
      console.error(`[cms-worker] the ordered pages of ${module.tenant}/${name} could not be computed`, error);
      return [{ type: name, pages: null }];
    }
  });
}

export type OrderCheckInput = OrderRelease & {
  baseUrl: string;
  pages: readonly OrderedPage[];
  /** Shared with the other checks of the same site (createPageFetcher). */
  fetchPage?: PageFetcher;
  pollMs?: number;
  timeoutMs?: number;
};

/**
 * Checks the declared pages until every one passes or the window closes; returns the pages still
 * failing, each with the reason of its last look that was made (as runLiveChecks does). It only reads:
 * nothing is resent. Never throws.
 */
export async function runOrderChecks(o: OrderCheckInput): Promise<LiveCheckFailure[]> {
  const pollMs = o.pollMs ?? DEFAULT_POLL_MS;
  const deadline = Date.now() + (o.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const base = o.baseUrl.replace(/\/+$/, '');
  const fetchPage = o.fetchPage ?? createPageFetcher();
  const results = await Promise.all(
    o.pages.map(async ({ path, ids }): Promise<LiveCheckFailure[]> => {
      if (!isSitePath(path)) return [{ path, reason: 'invalid_path' }];
      let reason: string | undefined;
      for (;;) {
        const look = checkOrder(await fetchPage(`${base}${path}`, deadline, MAX_PAGE_BYTES), ids, o);
        if (look.pass) return [];
        if (reason === undefined || look.reason !== NOT_MADE) reason = look.reason;
        const left = deadline - Date.now();
        if (left <= 0) return [{ path, reason }];
        await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, left)));
        // After a wait to the deadline there is no look, even when the timer fired just before it.
        if (pollMs >= left || Date.now() >= deadline) return [{ path, reason }];
      }
    }),
  );
  return results.flat();
}
