import { describe, expect, it, vi } from 'vitest';
import type { AnalyticsData, AnalyticsResult, RangeDays } from '@/lib/analytics/range';
import { createAnalyticsStore, FRESH_MS, prefetchInTurn } from '../store';

const data = (range: RangeDays, visitors: number = range): AnalyticsData => ({
  range,
  totals: { visitors, visits: visitors, pageviews: visitors },
  previous: { visitors: 0, visits: 0, pageviews: 0 },
  days: [],
  pages: [],
  referrers: [],
  contacts: [],
});
const ok = (range: RangeDays, visitors?: number): AnalyticsResult => ({ status: 'ok', data: data(range, visitors) });

/** A fetcher whose answers the test gives by hand, in any order. */
function manual() {
  const pending: { range: RangeDays; signal: AbortSignal; resolve: (r: AnalyticsResult) => void; reject: (e: unknown) => void }[] = [];
  const fetcher = vi.fn(
    (range: RangeDays, signal: AbortSignal) =>
      new Promise<AnalyticsResult>((resolve, reject) => {
        pending.push({ range, signal, resolve, reject });
      }),
  );
  const answer = async (range: RangeDays, result: AnalyticsResult = ok(range)) => {
    const at = pending.findIndex((p) => p.range === range);
    if (at < 0) throw new Error(`no request for ${range}`);
    pending.splice(at, 1)[0]!.resolve(result);
    await flush();
  };
  return { fetcher, pending, answer };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  let now = 1_000_000;
  const net = manual();
  const store = createAnalyticsStore({ fetcher: net.fetcher, clock: () => now });
  store.open();
  return { store, net, advance: (ms: number) => (now += ms), now: () => now };
}

describe('the analytics store', () => {
  it('shows a range it has never held as loading, asks for it once, then shows its own figures', async () => {
    const { store, net } = setup();
    expect(store.view(7)).toEqual({ state: 'loading' });
    store.select(7);
    store.select(7);
    store.prefetch(7);
    expect(net.fetcher).toHaveBeenCalledTimes(1);
    expect(store.view(7)).toEqual({ state: 'loading' });
    await net.answer(7);
    expect(store.view(7)).toEqual({ state: 'ok', data: data(7), refreshing: false });
  });

  it('shows a fresh range at once and asks nothing', async () => {
    const { store, net, advance } = setup();
    store.select(30);
    await net.answer(30);
    advance(FRESH_MS - 1);
    store.select(30);
    store.prefetch(30);
    expect(net.fetcher).toHaveBeenCalledTimes(1);
    expect(store.view(30)).toEqual({ state: 'ok', data: data(30), refreshing: false });
  });

  it('shows a stale range with a refresh under way, then the new figures', async () => {
    const { store, net, advance } = setup();
    store.select(30);
    await net.answer(30, ok(30, 1));
    advance(FRESH_MS);
    store.select(30);
    expect(net.fetcher).toHaveBeenCalledTimes(2);
    expect(store.view(30)).toEqual({ state: 'ok', data: data(30, 1), refreshing: true });
    await net.answer(30, ok(30, 2));
    expect(store.view(30)).toEqual({ state: 'ok', data: data(30, 2), refreshing: false });
  });

  it('lets a late answer fill only its own range, whatever the order the answers come in', async () => {
    const { store, net } = setup();
    store.select(30);
    store.select(7);
    store.select(90);
    await net.answer(90);
    await net.answer(30);
    await net.answer(7);
    expect(store.view(90)).toMatchObject({ state: 'ok', data: { range: 90 } });
    expect(store.view(30)).toMatchObject({ state: 'ok', data: { range: 30 } });
    expect(store.view(7)).toMatchObject({ state: 'ok', data: { range: 7 } });
  });

  it('keeps no failure: a failed range says so until it is chosen again, which asks again', async () => {
    const { store, net } = setup();
    store.select(7);
    await net.answer(7, { status: 'error' });
    expect(store.view(7)).toEqual({ state: 'error' });
    // Hovering it again doesn't hammer a failing Umami; choosing it does ask again.
    store.prefetch(7);
    expect(net.fetcher).toHaveBeenCalledTimes(1);
    store.select(7);
    expect(store.view(7)).toEqual({ state: 'loading' });
    expect(net.fetcher).toHaveBeenCalledTimes(2);
    await net.answer(7);
    expect(store.view(7)).toMatchObject({ state: 'ok' });
  });

  it('reads a request that throws, as an expired session or a network failure, as a failure', async () => {
    const { store, net } = setup();
    store.select(7);
    net.pending[0]!.reject(new TypeError('Failed to fetch'));
    await flush();
    expect(store.view(7)).toEqual({ state: 'error' });
  });

  it('says when the figures are not connected', async () => {
    const { store, net } = setup();
    store.select(7);
    await net.answer(7, { status: 'not-configured' });
    expect(store.view(7)).toEqual({ state: 'not-configured' });
  });

  it('drops stale figures whose refresh failed, rather than show them as current', async () => {
    const { store, net, advance } = setup();
    store.select(30);
    await net.answer(30);
    advance(FRESH_MS + 1);
    store.select(30);
    await net.answer(30, { status: 'error' });
    expect(store.view(30)).toEqual({ state: 'error' });
  });

  it("holds the server's own request for the first range, and asks nothing more for it", async () => {
    const { store, net, now } = setup();
    let resolve!: (r: AnalyticsResult) => void;
    const done = store.seed(30, new Promise<AnalyticsResult>((r) => (resolve = r)), now());
    store.select(30);
    store.prefetch(30);
    expect(net.fetcher).not.toHaveBeenCalled();
    expect(store.view(30)).toEqual({ state: 'loading' });
    resolve(ok(30));
    expect(await done).toBe(true);
    expect(store.view(30)).toEqual({ state: 'ok', data: data(30), refreshing: false });
  });

  it("counts the server's figures as old as the server's request, and refreshes them when that is stale", async () => {
    const { store, net, now } = setup();
    // A page brought back from the browser's history holds the figures it was first rendered with.
    expect(await store.seed(30, Promise.resolve(ok(30, 1)), now() - FRESH_MS - 1)).toBe(true);
    expect(store.view(30)).toEqual({ state: 'ok', data: data(30, 1), refreshing: true });
    expect(net.fetcher).toHaveBeenCalledTimes(1);
    await net.answer(30, ok(30, 2));
    expect(store.view(30)).toEqual({ state: 'ok', data: data(30, 2), refreshing: false });
  });

  it('lets a newer request for a range replace an older one still under way, whose answer is then ignored', async () => {
    const { store, net, now } = setup();
    store.select(30);
    const older = net.pending[0]!;
    let resolve!: (r: AnalyticsResult) => void;
    store.seed(30, new Promise<AnalyticsResult>((r) => (resolve = r)), now());
    expect(older.signal.aborted).toBe(true);
    resolve(ok(30, 2));
    await flush();
    older.resolve(ok(30, 1));
    await flush();
    expect(store.view(30)).toMatchObject({ state: 'ok', data: { totals: { visitors: 2 } } });
  });

  it('tells its listener of every change, and nothing after it is closed', async () => {
    const { store, net } = setup();
    const listener = vi.fn();
    store.subscribe(listener);
    store.select(7);
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    await net.answer(7);
    expect(listener.mock.calls.length).toBeGreaterThan(calls);
    store.close();
    const after = listener.mock.calls.length;
    store.select(30);
    expect(listener.mock.calls.length).toBe(after);
  });

  it('forgets everything when closed: requests under way are cancelled and their answers ignored', async () => {
    const { store, net } = setup();
    store.select(7);
    await net.answer(7);
    store.select(30);
    const request = net.pending[0]!;
    store.close();
    expect(request.signal.aborted).toBe(true);
    request.resolve(ok(30));
    await flush();
    // Opened again (React's development double mount), it holds nothing and asks afresh.
    store.open();
    expect(store.view(7)).toEqual({ state: 'loading' });
    expect(store.view(30)).toEqual({ state: 'loading' });
    store.select(7);
    expect(net.fetcher).toHaveBeenCalledTimes(3);
  });

  it('says which range is being read, and which figures were read last, of any range, for the size of placeholders only', async () => {
    const { store, net, advance } = setup();
    expect(store.latest()).toBeNull();
    store.select(30);
    expect(store.busy(30)).toBe(true);
    expect(store.busy(7)).toBe(false);
    await net.answer(30);
    expect(store.busy(30)).toBe(false);
    advance(1);
    store.select(90);
    await net.answer(90);
    expect(store.latest()?.range).toBe(90);
    // The latest figures never stand in for a range that isn't held.
    expect(store.view(7)).toEqual({ state: 'loading' });
  });

  it('asks nothing while closed', () => {
    const { store, net } = setup();
    store.close();
    store.select(7);
    store.prefetch(90);
    expect(net.fetcher).not.toHaveBeenCalled();
  });
});

describe('prefetchInTurn', () => {
  it('asks for one range at a time, each only when the browser is idle, and stops at a failure', async () => {
    const order: string[] = [];
    const answers = new Map<RangeDays, (ok: boolean) => void>();
    const prefetch = vi.fn(
      (range: RangeDays) =>
        new Promise<boolean>((resolve) => {
          order.push(`ask ${range}`);
          answers.set(range, resolve);
        }),
    );
    const idle = vi.fn(async () => (order.push('idle'), true));
    const run = prefetchInTurn([7, 90, 30], prefetch, idle);
    await flush();
    expect(order).toEqual(['idle', 'ask 7']);
    answers.get(7)!(true);
    await flush();
    expect(order).toEqual(['idle', 'ask 7', 'idle', 'ask 90']);
    answers.get(90)!(false);
    await run;
    expect(order).toEqual(['idle', 'ask 7', 'idle', 'ask 90']);
  });

  it('stops when waiting says no: hidden, saving data, or left', async () => {
    const prefetch = vi.fn(async () => true);
    await prefetchInTurn([7, 90], prefetch, async () => false);
    expect(prefetch).not.toHaveBeenCalled();
  });
});
