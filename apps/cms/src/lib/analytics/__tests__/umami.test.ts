import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTACT_EVENTS, loadAnalytics, parseRange, umamiDateRange } from '../umami';

const ID = '4ab8d9d1-4991-455d-bfa2-41afcc5a6219';
const BASE = 'https://umami.test';
const KEY = 'test-key-not-a-secret';
const DAY = 86_400_000;
// 2026-12-17 14:30 in Reykjavík (UTC+0).
const NOW = new Date(Date.UTC(2026, 11, 17, 14, 30, 5, 123));

type Call = { url: URL; init: RequestInit };
let calls: Call[];
let answer: (url: URL) => Response | Promise<Response>;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const STATS = { pageviews: 412, visitors: 133, visits: 158, bounces: 90, totaltime: 9000, comparison: { pageviews: 380, visitors: 140, visits: 150, bounces: 80, totaltime: 8000 } };
const SERIES = {
  pageviews: [
    { x: '2026-12-10', y: 20 },
    { x: '2026-12-17', y: 7 },
  ],
  sessions: [
    { x: '2026-12-10', y: 9 },
    { x: '2026-12-17', y: 3 },
  ],
};

/** Umami's answers by path and `type`, as v3.5.1 gives them. */
function umami(url: URL): Response {
  const path = url.pathname.replace(`/api/websites/${ID}/`, '');
  if (path === 'stats') return json(STATS);
  if (path === 'pageviews') return json(SERIES);
  const type = url.searchParams.get('type');
  if (type === 'path')
    return json([
      { x: '/', y: 90 },
      { x: '/verk', y: 40 },
    ]);
  if (type === 'referrer')
    return json([
      { x: 'google.com', y: 30 },
      { x: null, y: 2 },
      { x: '', y: 1 },
    ]);
  if (type === 'event')
    return json([
      { x: 'tel-click', y: 4 },
      { x: 'scroll-depth', y: 50 },
      { x: 'form-submit', y: 2 },
    ]);
  return json({ error: 'unexpected' }, 400);
}

beforeEach(() => {
  calls = [];
  answer = umami;
  vi.stubEnv('UMAMI_API_URL', BASE);
  vi.stubEnv('UMAMI_API_KEY', KEY);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      return answer(url);
    }),
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseRange', () => {
  it('takes 7, 30 and 90 days, and anything else is 30', () => {
    expect(parseRange('7')).toBe(7);
    expect(parseRange('30')).toBe(30);
    expect(parseRange('90')).toBe(90);
    for (const other of [undefined, '', '14', '7.0', ' 7', '07', '365', 'all', ['7'], ['7', '90']]) expect(parseRange(other)).toBe(30);
  });
});

// Umami v3.5.1, src/lib/date.ts parseDateRange('<n>day'): from the start of the day n days before
// today to the end of today, in the website's timezone; the UI then sends both as UTC milliseconds.
describe('umamiDateRange', () => {
  it('is the start of the day n days back to the end of today, Reykjavík time, as Umami\'s UI asks for "last n days"', () => {
    const today = Date.UTC(2026, 11, 17);
    for (const days of [7, 30, 90] as const) {
      const { startAt, endAt } = umamiDateRange(days, NOW);
      expect(startAt).toBe(today - days * DAY);
      expect(endAt).toBe(today + DAY - 1);
    }
    expect(new Date(umamiDateRange(7, NOW).startAt).toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(new Date(umamiDateRange(7, NOW).endAt).toISOString()).toBe('2026-12-17T23:59:59.999Z');
  });

  it('turns over at midnight in Reykjavík', () => {
    const lastMs = new Date(Date.UTC(2026, 11, 17, 23, 59, 59, 999));
    const firstMs = new Date(Date.UTC(2026, 11, 18, 0, 0, 0, 0));
    expect(umamiDateRange(7, lastMs).endAt).toBe(Date.UTC(2026, 11, 18) - 1);
    expect(umamiDateRange(7, firstMs).startAt).toBe(Date.UTC(2026, 11, 11));
  });

  // The rule above reads the Reykjavík day as the UTC day; that holds because Iceland keeps UTC all year.
  it('relies on Reykjavík being UTC+0 all year', () => {
    const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'Atlantic/Reykjavik', timeZoneName: 'longOffset' });
    for (const month of [0, 3, 6, 9]) expect(zone.formatToParts(new Date(Date.UTC(2026, month, 15))).find((p) => p.type === 'timeZoneName')?.value).toMatch(/^GMT(\+00:00)?$/);
  });
});

describe('loadAnalytics', () => {
  it('asks Umami only the fixed questions, for the manifest\'s website, the range and Reykjavík time', async () => {
    const result = await loadAnalytics(ID, 7, NOW);
    expect(result.status).toBe('ok');
    const range = { startAt: String(Date.UTC(2026, 11, 10)), endAt: String(Date.UTC(2026, 11, 18) - 1), timezone: 'Atlantic/Reykjavik' };
    const asked = calls.map(({ url }) => `${url.origin}${url.pathname}?${url.searchParams.toString()}`).sort();
    const query = (extra: Record<string, string>) => new URLSearchParams({ ...range, ...extra }).toString();
    expect(asked).toEqual(
      [
        `${BASE}/api/websites/${ID}/metrics?${query({ type: 'event', limit: '100' })}`,
        `${BASE}/api/websites/${ID}/metrics?${query({ type: 'path', limit: '10' })}`,
        `${BASE}/api/websites/${ID}/metrics?${query({ type: 'referrer', limit: '10' })}`,
        `${BASE}/api/websites/${ID}/pageviews?${query({ unit: 'day' })}`,
        `${BASE}/api/websites/${ID}/stats?${query({})}`,
      ].sort(),
    );
  });

  it('sends the key as a bearer token, never caches, times out, and follows no redirect', async () => {
    await loadAnalytics(ID, 30, NOW);
    expect(calls).toHaveLength(5);
    for (const { init } of calls) {
      expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${KEY}`);
      expect(init.cache).toBe('no-store');
      expect(init.redirect).toBe('error');
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.method ?? 'GET').toBe('GET');
    }
  });

  it('never sends a filter: only the range, timezone, unit, type and limit', async () => {
    await loadAnalytics(ID, 90, NOW);
    const allowed = new Set(['startAt', 'endAt', 'timezone', 'unit', 'type', 'limit']);
    for (const { url } of calls) for (const key of url.searchParams.keys()) expect(allowed).toContain(key);
  });

  it('asks all five at once', async () => {
    let open = 0;
    let most = 0;
    answer = async (url) => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open -= 1;
      return umami(url);
    };
    await loadAnalytics(ID, 30, NOW);
    expect(most).toBe(5);
  });

  it('reads the totals, the days, the pages, the referring sites and the contact actions', async () => {
    const result = await loadAnalytics(ID, 7, NOW);
    if (result.status !== 'ok') throw new Error(result.status);
    const { data } = result;
    expect(data.range).toBe(7);
    expect(data.totals).toEqual({ visitors: 133, visits: 158, pageviews: 412 });
    expect(data.previous).toEqual({ visitors: 140, visits: 150, pageviews: 380 });
    // Every day of the range, today included, with nothing where Umami had no row.
    expect(data.days).toHaveLength(8);
    expect(data.days[0]).toEqual({ date: '2026-12-10', visitors: 9, pageviews: 20 });
    expect(data.days[1]).toEqual({ date: '2026-12-11', visitors: 0, pageviews: 0 });
    expect(data.days[7]).toEqual({ date: '2026-12-17', visitors: 3, pageviews: 7 });
    expect(data.pages).toEqual([
      { name: '/', visitors: 90 },
      { name: '/verk', visitors: 40 },
    ]);
    // A row without a name is no site.
    expect(data.referrers).toEqual([{ name: 'google.com', visitors: 30 }]);
    // The three contact actions, in a fixed order, and no other event.
    expect(CONTACT_EVENTS).toEqual(['form-submit', 'tel-click', 'mailto-click']);
    expect(data.contacts).toEqual([
      { event: 'form-submit', count: 2 },
      { event: 'tel-click', count: 4 },
      { event: 'mailto-click', count: 0 },
    ]);
  });

  // The rehearsal of the upgrade (2026-12-17): with `timezone`, v3.2.0 writes a day as
  // "2026-11-16 00:00:00" and v3.5.1 as "2026-11-16T00:00:00Z". Both are read by their date.
  it.each([
    ['v3.2.0', '2026-12-12 00:00:00'],
    ['v3.5.1', '2026-12-12T00:00:00Z'],
    ['Postgres without a time', '2026-12-12'],
  ])('reads a day as Umami %s writes it', async (_, x) => {
    answer = (url) => (url.pathname.endsWith('/pageviews') ? json({ pageviews: [{ x, y: 5 }], sessions: [{ x, y: 2 }] }) : umami(url));
    const result = await loadAnalytics(ID, 7, NOW);
    if (result.status !== 'ok') throw new Error(result.status);
    expect(result.data.days[2]).toEqual({ date: '2026-12-12', visitors: 2, pageviews: 5 });
    expect(result.data.days.reduce((sum, day) => sum + day.pageviews, 0)).toBe(5);
  });

  describe('is not configured, and asks nothing,', () => {
    it.each([
      ['without the address', { UMAMI_API_URL: '' }],
      ['without the key', { UMAMI_API_KEY: '' }],
      ['with an address that is not a URL', { UMAMI_API_URL: 'e.litljomi.is' }],
      ['with a plain-http address off this machine', { UMAMI_API_URL: 'http://e.litljomi.is' }],
      ['with credentials in the address', { UMAMI_API_URL: 'https://user:pw@e.litljomi.is' }],
    ])('%s', async (_, env) => {
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
      expect(await loadAnalytics(ID, 30, NOW)).toEqual({ status: 'not-configured' });
      expect(calls).toEqual([]);
    });
  });

  it('takes plain http on this machine, for a local mock', async () => {
    vi.stubEnv('UMAMI_API_URL', 'http://127.0.0.1:4599/');
    expect((await loadAnalytics(ID, 30, NOW)).status).toBe('ok');
    expect(calls[0]!.url.origin).toBe('http://127.0.0.1:4599');
  });

  it('refuses a website id that is not a canonical UUID, and asks nothing', async () => {
    for (const id of ['../users', ID.toUpperCase(), `${ID}/stats`, '']) {
      expect(await loadAnalytics(id, 30, NOW)).toEqual({ status: 'error' });
    }
    expect(calls).toEqual([]);
  });

  describe('fails as a whole, and logs neither the key nor the answer,', () => {
    const secretBody = 'BODY-THAT-MUST-NOT-BE-LOGGED';
    it.each([
      ['on 401', () => new Response(secretBody, { status: 401 })],
      ['on 500', () => new Response(secretBody, { status: 500 })],
      ['on a body that is not JSON', () => new Response(secretBody, { status: 200 })],
      ['on an answer of another shape', () => json({ pageviews: 'many', note: secretBody })],
      ['on a timeout', () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))],
      ['on a network error', () => Promise.reject(new TypeError('fetch failed'))],
    ])('%s', async (_, fail) => {
      answer = (url) => (url.pathname.endsWith('/stats') ? fail() : umami(url));
      expect(await loadAnalytics(ID, 30, NOW)).toEqual({ status: 'error' });
      const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
      expect(logged).not.toContain(KEY);
      expect(logged).not.toContain(secretBody);
    });
  });

  it('reads the environment when asked, not when loaded', async () => {
    vi.stubEnv('UMAMI_API_KEY', 'another-key');
    await loadAnalytics(ID, 30, NOW);
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe('Bearer another-key');
  });
});
