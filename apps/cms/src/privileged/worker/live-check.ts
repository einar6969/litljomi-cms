// Worker step 3b: content-specific live confirmation (spec §7.3, §7.4; plan Task 21, decisions 7
// and 35). A page proves an entry live only through the entry marker rendered from the same data
// as its content: the release marker in the layout is never read here.
import type { LiveCheck } from '@litljomi/cms-schema';
import { scanEntryMarkers } from '@litljomi/cms-sdk';
import { POINTER_MAX_AGE_S } from './storage-paths';

/** §7.4: poll about every 3 seconds, up to 60 seconds. */
export const DEFAULT_POLL_MS = 3_000;
export const DEFAULT_TIMEOUT_MS = 60_000;
/**
 * When the first poll misses, what is still pending is checked again this long after it, within the
 * first interval. The worker runs beside the database and the sites elsewhere (decision 85), so its
 * first request can reach an edge that has not dropped the expired page yet; without these the next
 * look was a whole interval away. They can only confirm sooner: a miss on one never counts towards a
 * resend. One is made only when, going by how long the checks just took, it will have answered before
 * the second poll, so a slow page or a large delivery keeps its polls and resends where they were.
 */
export const EARLY_RECHECKS_MS = [500, 1_000, 2_000] as const;
/** One page fetch may take at most this long (and never past the window). */
const FETCH_TIMEOUT_MS = 10_000;
/** A page is read up to this size; a larger one fails its check (and bounds the marker scan). */
export const MAX_PAGE_BYTES = 5 * 1024 * 1024;
/** The resend waits this long past the pointer's max-age after it was written (§7.4, decision 48). */
export const RESEND_MARGIN_MS = 1_000;
/**
 * Phase 1b (docs-1.0:docs/plans/2026-12-03-publish-latency.md §4.6): with `maxResends` above 1, a further
 * resend waits this long after the previous one, and counts only misses seen on a poll that began at
 * least RESEND_SETTLE_MS after it (a regeneration in flight is not a miss).
 */
export const RESEND_INTERVAL_MS = 10_000;
export const RESEND_SETTLE_MS = 2_000;
/** At most this many fetches run at a time through one page fetcher (one site, one delivery). */
export const MAX_CONCURRENT_FETCHES = 6;

/**
 * The error of a fetch that was not made, because its window had closed by the time it could be. It says
 * nothing about the page, so it never replaces the reason of a look that was made.
 */
export const NOT_MADE = 'timeout';

export type LiveCheckFailure = { path: string; reason: string };

export type LiveCheckInput = {
  baseUrl: string;
  checks: LiveCheck[];
  /**
   * The entry's own public path: an `absent` check of it passes only on 404. Null for an entry with
   * no page of its own (A7): every check is then of a shared page, and an `absent` one passes on 200.
   */
  ownPath: string | null;
  entry: { id: string; contentHash: string | null };
  mediaUrls: string[];
  /** Sends the webhook again; called at most `maxResends` times per run. */
  resend: () => Promise<void>;
  /** How many resends one run may make (default 1, decision 48.1); see RESEND_INTERVAL_MS. */
  maxResends?: number;
  /**
   * When the webhook was last sent before this run (epoch ms; Phase 1b's renotify of a site that reads
   * the CDN pointer). The first resend then waits RESEND_INTERVAL_MS after it, and only misses on polls
   * begun RESEND_SETTLE_MS after it count. Absent: decision 48's rule alone.
   */
  lastSentAt?: number;
  /** The interval between resends (default RESEND_INTERVAL_MS); injectable for tests. */
  resendIntervalMs?: number;
  /**
   * When the pointer was written (epoch ms, wall time as `Date.now()`): the resend waits until a
   * CDN can no longer serve the pointer from before it (decision 48). Absent: that moment counts as
   * past.
   */
  pointerWrittenAt?: number;
  /**
   * Fetches the pages and media. Share one (createPageFetcher) between the runs of one delivery to
   * one site, so they share identical fetches and its concurrency bound; default: one per run.
   */
  fetchPage?: PageFetcher;
  pollMs?: number;
  timeoutMs?: number;
  /**
   * One look and no more (a proof's second look): every check is made once, so a page that only comes
   * right on a later request fails, as it would for a visitor.
   */
  once?: true;
};

export type FetchedPage = { status: number; body: string | null; error?: string };
/** GET `url` without redirects or caching, its body read up to `maxBytes` (0: not read), by `deadline`. */
export type PageFetcher = (url: string, deadline: number, maxBytes: number) => Promise<FetchedPage>;

/**
 * A page fetcher that runs at most `maxConcurrent` fetches at a time and makes an identical fetch
 * (same URL and size cap) once while it is in flight or waiting, every caller getting its result
 * (Task 21 security r1). A fetch still waiting for a slot when its deadline has passed is not made
 * (NOT_MADE). Create one after the site was notified: a shared fetch then always started after it.
 */
export function createPageFetcher(maxConcurrent = MAX_CONCURRENT_FETCHES): PageFetcher {
  let active = 0;
  const waiting: Array<() => void> = [];
  const shared = new Map<string, Promise<FetchedPage>>();

  async function limited(url: string, deadline: number, maxBytes: number): Promise<FetchedPage> {
    if (active < maxConcurrent) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve)); // the slot is handed over
    try {
      if (Date.now() >= deadline) return { status: 0, body: null, error: NOT_MADE };
      return await fetchCapped(url, deadline, maxBytes);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  return (url, deadline, maxBytes) => {
    const key = `${maxBytes} ${url}`;
    let result = shared.get(key);
    if (!result) {
      result = limited(url, deadline, maxBytes).finally(() => shared.delete(key));
      shared.set(key, result);
    }
    return result;
  };
}

/** A root-relative path on the site itself (`/…`, not `//…`): the only kind a check may fetch. */
export const isSitePath = (path: string): boolean => path.startsWith('/') && !path.startsWith('//') && !path.includes('\\');

/**
 * Polls every check and media URL until all pass or the window closes (§7.4):
 *
 * - `present`: 200 and an entry marker `{ id, hash: contentHash }` (scanEntryMarkers' markers).
 * - `absent`: no entry marker carrying the id at all, whatever its hash (scanEntryMarkers' ids, so
 *   an incomplete marker fails closed), on a page scanned to its end (an incomplete scan fails,
 *   `scan_incomplete`); the own path must answer 404, any other page 200 (an error page proves
 *   nothing about the page). An entry without an own path (`ownPath` null) has only other pages.
 * - media: every URL answers 200.
 *
 * After a first poll that misses, the pending checks are also made at EARLY_RECHECKS_MS, by the same
 * rules, as far as those moments fall before the second poll. Below, "poll" means the regular ones.
 *
 * When a page check fails on any poll after the first (the first request triggers regeneration), for
 * whatever reason (decision 48.1: a page built from an old pointer shows the old hash, no marker,
 * a 404 or a marker it should not), `resend()` is called, once by default, but no earlier than the
 * pointer's max-age plus RESEND_MARGIN_MS after `pointerWrittenAt` (a site regenerating sooner may
 * read the old pointer from the CDN again, decision 48), within the window; at once when that
 * moment has passed. With `maxResends` above 1 (Phase 1b), a page that misses again on a poll begun
 * at least RESEND_SETTLE_MS after a resend is resent again, no sooner than RESEND_INTERVAL_MS after
 * it, up to `maxResends` in all, within the window. Each check is fetched through `fetchPage` without following redirects, with
 * no cache, and read up to MAX_PAGE_BYTES.
 * A check path must be root-relative (`/…`, not `//…`). The failures are the checks still failing
 * at the end, each with the reason of its last look that was made (NOT_MADE when none was). Never throws.
 */
export async function runLiveChecks(o: LiveCheckInput): Promise<{ live: boolean; failures: LiveCheckFailure[] }> {
  const pollMs = o.pollMs ?? DEFAULT_POLL_MS;
  const deadline = Date.now() + (o.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const base = o.baseUrl.replace(/\/+$/, '');
  const fetchPage = o.fetchPage ?? createPageFetcher();

  type Item = { key: string; path: string; page: boolean; evaluate: () => Promise<{ pass: boolean; reason: string }> };
  const failures: LiveCheckFailure[] = [];
  const items: Item[] = [];
  o.checks.forEach((check, i) => {
    if (!isSitePath(check.path)) {
      failures.push({ path: check.path, reason: 'invalid_path' });
      return;
    }
    items.push({ key: `check:${i}`, path: check.path, page: true, evaluate: () => evaluateCheck(check, `${base}${check.path}`) });
  });
  o.mediaUrls.forEach((url, i) => {
    items.push({
      key: `media:${i}`,
      path: url,
      page: false,
      evaluate: async () => {
        const r = await fetchPage(url, deadline, 0);
        return { pass: r.status === 200, reason: r.error ?? `status ${r.status}` };
      },
    });
  });

  async function evaluateCheck(check: LiveCheck, url: string): Promise<{ pass: boolean; reason: string }> {
    const r = await fetchPage(url, deadline, MAX_PAGE_BYTES);
    if (r.error) return { pass: false, reason: r.error };
    const scanned = scanEntryMarkers(r.body ?? '');
    if (check.expect === 'present') {
      if (o.entry.contentHash === null) return { pass: false, reason: 'no_content_hash' };
      const mine = scanned.markers.filter((m) => m.id === o.entry.id);
      if (r.status !== 200) return { pass: false, reason: `status ${r.status}` };
      if (mine.some((m) => m.hash === o.entry.contentHash)) return { pass: true, reason: '' };
      return { pass: false, reason: mine.length > 0 ? 'stale_hash' : 'marker_missing' };
    }
    if (scanned.ids.includes(o.entry.id)) return { pass: false, reason: 'marker_present' };
    // A page the scan could not read to its end proves nothing about the rest (inconclusive).
    if (!scanned.complete) return { pass: false, reason: 'scan_incomplete' };
    const wanted = o.ownPath !== null && check.path === o.ownPath ? 404 : 200;
    return r.status === wanted ? { pass: true, reason: '' } : { pass: false, reason: `status ${r.status}` };
  }

  const pending = new Map(items.map((item) => [item.key, item]));
  const lastReason = new Map<string, string>();
  // Never past the window: the loop ends at the deadline (with the default window, write + 31 s is
  // always inside it, since the pointer is written before the window opens).
  const resendAt = (o.pointerWrittenAt ?? -Infinity) + POINTER_MAX_AGE_S * 1_000 + RESEND_MARGIN_MS;
  const maxResends = o.maxResends ?? 1;
  let missSeen = false;
  let resends = 0;
  let lastResendAt = o.lastSentAt ?? -Infinity;
  // The first resend keeps decision 48's moment (and waits RESEND_INTERVAL_MS after a send made just
  // before the run); a further one waits RESEND_INTERVAL_MS after the last.
  const interval = o.resendIntervalMs ?? RESEND_INTERVAL_MS;
  // Never longer than the interval (2 s of the default 10 s; scaled down with a test's interval).
  const settle = Math.min(RESEND_SETTLE_MS, interval);
  const firstDue = Math.max(resendAt, o.lastSentAt === undefined ? -Infinity : o.lastSentAt + interval);
  const dueAt = () => (resends === 0 ? firstDue : lastResendAt + interval);
  const resendWhenDue = async () => {
    if (!missSeen || resends >= maxResends || Date.now() < dueAt()) return;
    resends++;
    lastResendAt = Date.now();
    missSeen = false;
    try {
      await o.resend();
    } catch (error) {
      console.error('[cms-worker] live check: sending the webhook again failed', error);
    }
  };
  /** Makes every pending check once; whether a page check (not a media URL) failed. */
  const checkPending = async (): Promise<boolean> => {
    let missed = false;
    await Promise.all(
      [...pending.values()].map(async (item) => {
        const result = await item.evaluate();
        if (result.pass) pending.delete(item.key);
        else {
          if (result.reason !== NOT_MADE || !lastReason.has(item.key)) lastReason.set(item.key, result.reason);
          if (item.page) missed = true;
        }
      }),
    );
    return missed;
  };
  for (let round = 1; ; round++) {
    const roundStartedAt = Date.now();
    const missed = await checkPending();
    if (pending.size === 0 || o.once) break;
    // Deliberately sticky: once a page missed, the resend goes out when due while any check is still
    // pending, even if that page has passed or failed differently since.
    if (missed && round > 1 && roundStartedAt >= lastResendAt + settle) missSeen = true;
    await resendWhenDue();
    const left = deadline - Date.now();
    if (left <= 0) break;
    const roundEndedAt = Date.now();
    const nextPoll = roundEndedAt + Math.min(pollMs, left);
    if (round === 1) {
      // Its result is not looked at for a resend: only a regular poll's miss arms one (below).
      let took = roundEndedAt - roundStartedAt;
      for (const after of EARLY_RECHECKS_MS) {
        const at = roundEndedAt + after;
        if (at < Date.now()) continue; // the recheck before it took longer
        if (at >= nextPoll || at + took > nextPoll) break;
        await sleepUntil(at);
        const recheckStartedAt = Date.now();
        await checkPending();
        took = Date.now() - recheckStartedAt;
        if (pending.size === 0) break;
      }
      if (pending.size === 0) break;
    }
    // A resend due before the next poll is sent at its moment; the poll keeps its time. Since
    // dueAt() < nextPoll <= deadline here, the resend never falls outside the window.
    if (missSeen && resends < maxResends && dueAt() < nextPoll) {
      await sleepUntil(dueAt());
      await resendWhenDue();
    }
    await sleepUntil(nextPoll);
    if (Date.now() >= deadline) break;
  }
  for (const item of pending.values()) failures.push({ path: item.path, reason: lastReason.get(item.key) ?? 'unknown' });
  return { live: failures.length === 0, failures };
}

/**
 * Waits until `Date.now()` has reached `at`, and one timer at least. A single timer can fire just before
 * its time: a poll then began inside the window and found it closed, and a resend wasn't due yet.
 */
export async function sleepUntil(at: number): Promise<void> {
  do await new Promise((resolve) => setTimeout(resolve, Math.max(0, at - Date.now())));
  while (Date.now() < at);
}

/** GET without redirects or caching, the body read up to `maxBytes` (0: not read). */
async function fetchCapped(url: string, deadline: number, maxBytes: number): Promise<FetchedPage> {
  const timeout = Math.max(1_000, Math.min(FETCH_TIMEOUT_MS, deadline - Date.now()));
  let response: Response;
  try {
    response = await fetch(url, { method: 'GET', redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(timeout) });
  } catch {
    return { status: 0, body: null, error: 'fetch_failed' };
  }
  if (maxBytes === 0 || response.body === null) {
    await response.body?.cancel().catch(() => {});
    return { status: response.status, body: null };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        return { status: response.status, body: null, error: 'too_large' };
      }
      chunks.push(value);
    }
  } catch {
    return { status: response.status, body: null, error: 'read_failed' };
  }
  return { status: response.status, body: Buffer.concat(chunks).toString('utf8') };
}
