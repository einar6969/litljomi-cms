import { combine, settled, type AnalyticsData, type AnalyticsResult, type DetailsResult, type RangeDays, type Summary, type SummaryResult } from '@/lib/analytics/range';

// What „Tölfræði“ holds of the figures it has read, while it is open (decision 101). One store per
// view (AnalyticsView makes it), in memory and nowhere else: it dies with the view, so leaving the
// page, choosing another tenant (the view is keyed by the tenant) or signing out (which leaves the
// page) forgets it. Each range is held apart with its own figures as Umami calculated them, and
// nothing is derived from another range. Every request goes to the page's own route, which
// authorizes it afresh (tolfraedi/gogn/route.ts).
//
// The order rules, which reviews of this kind of state look for first:
// - A range's answer fills only that range, so a late answer can never overwrite the range in view.
// - At most one request per range is under way; asking again joins it. A newer request for a range
//   (the server's, on a new render) replaces the older one, whose answer is then ignored.
// - The server's request for the first range comes in two parts: its summary is shown as soon as it
//   is in, and the whole is held once the details are too. A summary is never held on its own.
// - Failures are not kept: a failed range says so until it is chosen again, which asks again.
// - Stale figures whose refresh fails are dropped, never shown as current.
// - Once closed, nothing is asked and no answer is read.

/**
 * How long figures count as fresh: chosen again within this, a range is shown and nothing is asked;
 * chosen later, it is shown as being read again. Not an expiry: nothing is re-read or dropped on a
 * timer (decision 101.1); the view forgets everything when it closes or the browser signs out.
 */
export const FRESH_MS = 120_000;

export type Fetcher = (range: RangeDays, signal: AbortSignal) => Promise<AnalyticsResult>;

/**
 * What the view shows for a range. `refreshing`: the figures are the range's own, older than
 * FRESH_MS, and newer ones are on their way. `summary`: the overview of the server's first request,
 * in while its details are still read, or after they failed.
 */
export type RangeView =
  { state: 'loading'; summary: Summary | null } | { state: 'ok'; data: AnalyticsData; refreshing: boolean } | { state: 'error'; summary: Summary | null } | { state: 'not-configured' };

type Request = { promise: Promise<boolean>; controller: AbortController | null };

export type AnalyticsStore = ReturnType<typeof createAnalyticsStore>;

export function createAnalyticsStore({ fetcher, clock = () => Date.now(), freshMs = FRESH_MS }: { fetcher: Fetcher; clock?: () => number; freshMs?: number }) {
  const held = new Map<RangeDays, { data: AnalyticsData; fetchedAt: number }>();
  const failed = new Map<RangeDays, { status: 'error' | 'not-configured'; summary: Summary | null }>();
  const partial = new Map<RangeDays, Summary>();
  const underway = new Map<RangeDays, Request>();
  const listeners = new Set<() => void>();
  let open = false;

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  const isFresh = (range: RangeDays): boolean => {
    const entry = held.get(range);
    return entry !== undefined && clock() - entry.fetchedAt < freshMs;
  };

  /**
   * Follows one request for `range` and, if it is still that range's latest when it ends, keeps what
   * it brought. `summary`: the request's first part, shown while the rest is read.
   */
  function track(range: RangeDays, source: PromiseLike<AnalyticsResult>, controller: AbortController | null, fetchedAt?: number, summary?: PromiseLike<SummaryResult>): Promise<boolean> {
    underway.get(range)?.controller?.abort();
    partial.delete(range);
    const request: Request = { controller, promise: Promise.resolve(false) };
    const current = () => open && underway.get(range) === request;
    if (summary) {
      void settled(summary).then((first) => {
        if (!current() || first.status !== 'ok') return;
        partial.set(range, first.data);
        notify();
      });
    }
    // `settled`: a real promise around the source, which React hands over as a thenable whose `then` returns nothing.
    request.promise = settled(source).then((result) => {
      if (!current()) return false;
      underway.delete(range);
      const shown = partial.get(range) ?? null;
      partial.delete(range);
      if (result.status === 'ok') {
        held.set(range, { data: result.data, fetchedAt: Math.min(clock(), fetchedAt ?? Infinity) });
        failed.delete(range);
      } else {
        held.delete(range);
        failed.set(range, { status: result.status, summary: result.status === 'error' ? shown : null });
      }
      notify();
      return result.status === 'ok';
    });
    underway.set(range, request);
    notify();
    return request.promise;
  }

  function load(range: RangeDays): Promise<boolean> {
    if (!open) return Promise.resolve(false);
    const current = underway.get(range);
    if (current) return current.promise;
    const controller = new AbortController();
    return track(range, fetcher(range, controller.signal), controller);
  }

  return {
    /** Starts (or, after `close`, restarts) the store, empty. */
    open() {
      open = true;
    },
    /** Cancels what is under way and forgets everything; nothing is asked or read until `open`. */
    close() {
      open = false;
      for (const request of underway.values()) request.controller?.abort();
      underway.clear();
      held.clear();
      failed.clear();
      partial.clear();
      listeners.clear();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    view(range: RangeDays): RangeView {
      const entry = held.get(range);
      if (entry) return { state: 'ok', data: entry.data, refreshing: underway.has(range) };
      const failure = failed.get(range);
      if (failure) return failure.status === 'error' ? { state: 'error', summary: failure.summary } : { state: 'not-configured' };
      return { state: 'loading', summary: partial.get(range) ?? null };
    },
    /** Whether a request for `range` is under way. */
    busy(range: RangeDays): boolean {
      return underway.has(range);
    },
    /** The figures read last, of any range: only for the size of placeholders, never shown for another range. */
    latest(): AnalyticsData | null {
      let newest: { data: AnalyticsData; fetchedAt: number } | null = null;
      for (const entry of held.values()) if (!newest || entry.fetchedAt >= newest.fetchedAt) newest = entry;
      return newest?.data ?? null;
    },
    /** The editor chose `range`: a failure is forgotten, and anything but fresh figures is asked for. */
    select(range: RangeDays): void {
      if (!open) return;
      if (failed.delete(range)) notify();
      if (!isFresh(range)) void load(range);
    },
    /** Asks for `range` ahead of a choice, unless its figures are fresh, already asked for, or just failed. True when they are held. */
    prefetch(range: RangeDays): Promise<boolean> {
      if (!open || failed.has(range)) return Promise.resolve(false);
      if (isFresh(range)) return Promise.resolve(true);
      return load(range);
    },
    /**
     * The server's own request for the range the page was rendered with, in its two parts, started at
     * `requestedAt` (server time). Its figures count as that old, so a page brought back from the
     * browser's history with old figures shows them as stale and asks again.
     */
    seed(range: RangeDays, parts: { summary: PromiseLike<SummaryResult>; details: PromiseLike<DetailsResult> }, requestedAt: number): Promise<boolean> {
      if (!open) return Promise.resolve(false);
      return track(range, combine(parts.summary, parts.details), null, requestedAt, parts.summary).then((ok) => {
        if (ok && !isFresh(range)) void load(range);
        return ok;
      });
    },
  };
}

/**
 * Asks for `ranges` ahead of the editor's choice, one at a time: each waits until `idle` says the
 * browser is free (false: hidden, saving data, or the view is gone, and nothing more is asked), and
 * a failure stops the rest, so a struggling Umami is not asked more.
 */
export async function prefetchInTurn(ranges: readonly RangeDays[], prefetch: (range: RangeDays) => Promise<boolean>, idle: () => Promise<boolean>): Promise<void> {
  for (const range of ranges) {
    if (!(await idle())) return;
    if (!(await prefetch(range))) return;
  }
}
