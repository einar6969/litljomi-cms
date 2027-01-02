import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTACT_EVENTS } from '../range';
import { loadAnalytics, loadSummary } from '../umami';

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
        // Asked for widely, so a service's small hosts are gathered before the list is cut to ten: one request still.
        `${BASE}/api/websites/${ID}/metrics?${query({ type: 'referrer', limit: '100' })}`,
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

  it('asks all five questions at once: stats, pageviews, pages, referring sites, events', async () => {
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
    expect(calls.map(({ url }) => `${url.pathname.split('/').pop()}${url.searchParams.get('type') ? `:${url.searchParams.get('type')}` : ''}`)).toEqual(['stats', 'pageviews', 'metrics:path', 'metrics:referrer', 'metrics:event']);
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
    // A service's one host is named by the service, with the host's own figure.
    expect(data.sources).toEqual([{ service: 'google', hosts: [{ name: 'google.com', visitors: 30 }], visitors: 30 }]);
    // The three contact actions, in a fixed order, and no other event.
    expect(CONTACT_EVENTS).toEqual(['form-submit', 'tel-click', 'mailto-click']);
    expect(data.contacts).toEqual([
      { event: 'form-submit', count: 2 },
      { event: 'tel-click', count: 4 },
      { event: 'mailto-click', count: 0 },
    ]);
  });

  // Decision 122.8: a module names the events counted. They choose rows of Umami's one answer, in the
  // module's order; an event it doesn't name is not there, a contact action included, and one Umami
  // has no row for counts nought. Nothing of them is sent to Umami.
  it('counts the events it is given, in their order, and none other', async () => {
    const result = await loadAnalytics(ID, 7, NOW, undefined, ['scroll-depth', 'form-submit', 'quote-started']);
    if (result.status !== 'ok') throw new Error('expected figures');
    expect(result.data.contacts).toEqual([
      { event: 'scroll-depth', count: 50 },
      { event: 'form-submit', count: 2 },
      { event: 'quote-started', count: 0 },
    ]);
    expect(calls.map((call) => call.url).join(' ')).not.toMatch(/scroll-depth|quote-started/);
  });

  // ST-05 (Einar, 2026-12-29): Umami's figure for a referring host is its distinct visitors, so a service's
  // hosts are gathered under it with each host's own figure, and nothing is added up.
  it('gathers the hosts of one service, each with the figure Umami gave it and no total, and cuts to ten after gathering', async () => {
    const hosts: [string, number][] = [['facebook.com', 120], ['mbl.is', 80], ...Array.from({ length: 10 }, (_, i): [string, number] => [`vefur-${i}.is`, 70 - i]), ['m.facebook.com', 45], ['com.facebook.katana', 4]];
    answer = (url) => (url.searchParams.get('type') === 'referrer' ? json(hosts.map(([x, y]) => ({ x, y }))) : umami(url));
    const result = await loadAnalytics(ID, 30, NOW);
    if (result.status !== 'ok') throw new Error(result.status);
    const { sources: referrers } = result.data;
    // The hosts as they were listed before the gathering: the ten largest, each its own row.
    expect(result.data.referrers).toEqual(hosts.slice(0, 10).map(([name, visitors]) => ({ name, visitors })));
    expect(referrers).toHaveLength(10);
    expect(referrers[0]).toEqual({
      service: 'facebook',
      hosts: [
        { name: 'facebook.com', visitors: 120 },
        { name: 'm.facebook.com', visitors: 45 },
        { name: 'com.facebook.katana', visitors: 4 },
      ],
      visitors: null,
    });
    expect(referrers[1]).toEqual({ service: null, hosts: [{ name: 'mbl.is', visitors: 80 }], visitors: 80 });
    // No number in the list is one Umami did not give.
    const given = new Set(hosts.map(([, y]) => y));
    for (const source of referrers) for (const figure of [source.visitors, ...source.hosts.map((h) => h.visitors)]) if (figure !== null) expect(given.has(figure)).toBe(true);
    expect(calls.filter(({ url }) => url.pathname.endsWith('/metrics') && url.searchParams.get('type') === 'referrer')).toHaveLength(1);
    expect(calls).toHaveLength(5);
  });

  it("gives a service's one host no service figure when Umami answered with as many rows as were asked for", async () => {
    const full = [{ x: 'google.com', y: 500 }, ...Array.from({ length: 99 }, (_, i) => ({ x: `vefur-${i}.is`, y: 200 - i }))];
    answer = (url) => (url.searchParams.get('type') === 'referrer' ? json(full) : umami(url));
    const result = await loadAnalytics(ID, 90, NOW);
    if (result.status !== 'ok') throw new Error(result.status);
    // Another host of the service may be among the rows Umami did not give: the figure stays the host's.
    expect(result.data.sources[0]).toEqual({ service: 'google', hosts: [{ name: 'google.com', visitors: 500 }], visitors: null });
    expect(result.data.sources[1]).toEqual({ service: null, hosts: [{ name: 'vefur-0.is', visitors: 200 }], visitors: 200 });
    expect(result.data.referrers).toHaveLength(10);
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

describe('one result per period', () => {
  it('gives the whole of a period at once: totals, days, pages, referring sites and contact actions', async () => {
    const result = await loadAnalytics(ID, 7, NOW);
    if (result.status !== 'ok') throw new Error(result.status);
    expect(Object.keys(result.data).sort()).toEqual(['contacts', 'days', 'pages', 'previous', 'range', 'referrers', 'sources', 'totals']);
    expect(calls).toHaveLength(5);
  });

  it.each([
    ['stats', (url: URL) => url.pathname.endsWith('/stats')],
    ['pageviews', (url: URL) => url.pathname.endsWith('/pageviews')],
    ['metrics:path', (url: URL) => url.searchParams.get('type') === 'path'],
    ['metrics:referrer', (url: URL) => url.searchParams.get('type') === 'referrer'],
    ['metrics:event', (url: URL) => url.searchParams.get('type') === 'event'],
  ])('fails the whole period when %s fails, and logs which request and why only', async (name, failing) => {
    answer = (url) => (failing(url) ? new Response('down', { status: 502 }) : umami(url));
    expect(await loadAnalytics(ID, 30, NOW)).toEqual({ status: 'error' });
    expect(calls).toHaveLength(5);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(`analytics: umami ${name} 502`);
  });

  it('leaves no rejection unhandled when several requests fail', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      answer = () => Promise.reject(new TypeError('fetch failed'));
      expect(await loadAnalytics(ID, 30, NOW)).toEqual({ status: 'error' });
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('aborts every question to Umami once the request it reads for is abandoned, and logs nothing for it', async () => {
    const abandoned = new AbortController();
    // The browser goes away while pageviews is asked: the fetch is aborted, as a real one is.
    answer = async (url) => {
      if (!url.pathname.endsWith('/pageviews')) return umami(url);
      abandoned.abort();
      throw new DOMException('This operation was aborted', 'AbortError');
    };
    expect(await loadAnalytics(ID, 30, NOW, abandoned.signal)).toEqual({ status: 'error' });
    // All five were sent at once; the abandoned request aborts each of them.
    expect(calls).toHaveLength(5);
    for (const { init } of calls) expect(init.signal?.aborted).toBe(true);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('asks nothing for a request abandoned before it starts', async () => {
    const abandoned = new AbortController();
    abandoned.abort();
    expect(await loadAnalytics(ID, 30, NOW, abandoned.signal)).toEqual({ status: 'error' });
    expect(calls).toEqual([]);
  });

  it("exports the period's loader, for the page and its route alike, and the start page's summary", async () => {
    expect(Object.keys(await import('../umami')).sort()).toEqual(['TIMEZONE', 'loadAnalytics', 'loadSummary']);
  });
});

describe('loadSummary', () => {
  // 30 days back from today and today itself, in Reykjavík; the period before is as long and ends just before.
  const START = Date.UTC(2026, 10, 17);
  const END = Date.UTC(2026, 11, 18) - 1;
  const LENGTH = END - START + 1;
  const COMPARED = {
    ...SERIES,
    compare: {
      pageviews: [{ x: '2026-10-17', y: 11 }],
      sessions: [
        { x: '2026-10-17', y: 5 },
        { x: '2026-11-16', y: 8 },
        // Two rows of one day are added up.
        { x: '2026-11-16T12:00:00Z', y: 1 },
      ],
    },
  };
  const summary = (url: URL): Response => (url.pathname.endsWith('/pageviews') ? json(COMPARED) : umami(url));

  it('asks three questions: the totals, the days with the period before, the pages', async () => {
    answer = summary;
    const result = await loadSummary(ID, NOW);
    expect(result.status).toBe('ok');
    const range = { startAt: String(START), endAt: String(END), timezone: 'Atlantic/Reykjavik' };
    const query = (extra: Record<string, string>) => new URLSearchParams({ ...range, ...extra }).toString();
    expect(calls.map(({ url }) => `${url.origin}${url.pathname}?${url.searchParams.toString()}`).sort()).toEqual(
      [
        `${BASE}/api/websites/${ID}/metrics?${query({ type: 'path', limit: '10' })}`,
        `${BASE}/api/websites/${ID}/pageviews?${query({ unit: 'day', compare: 'prev' })}`,
        `${BASE}/api/websites/${ID}/stats?${query({})}`,
      ].sort(),
    );
    for (const { init } of calls) expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${KEY}`);
  });

  it('gives every day of the window, each beside its day of the period before', async () => {
    answer = summary;
    const result = await loadSummary(ID, NOW);
    if (result.status !== 'ok') throw new Error(result.status);
    const { days, totals, previous, pages } = result.data;
    expect(days).toHaveLength(31);
    // Visitors and page views of both periods, each day beside its day of the period before, with that day's date.
    expect(days[0]).toEqual({ date: '2026-11-17', prevDate: '2026-10-17', visitors: 0, pageviews: 0, prevVisitors: 5, prevPageviews: 11 });
    expect(days.at(-1)).toEqual({ date: '2026-12-17', prevDate: '2026-11-16', visitors: 3, pageviews: 7, prevVisitors: 9, prevPageviews: 0 });
    expect(days.find((day) => day.date === '2026-12-10')).toEqual({ date: '2026-12-10', prevDate: '2026-11-09', visitors: 9, pageviews: 20, prevVisitors: 0, prevPageviews: 0 });
    expect(new Date(START - LENGTH).toISOString().slice(0, 10)).toBe('2026-10-17');
    expect(totals).toEqual({ visitors: 133, visits: 158, pageviews: 412 });
    expect(previous).toEqual({ visitors: 140, visits: 150, pageviews: 380 });
    expect(pages).toEqual([
      { name: '/', visitors: 90 },
      { name: '/verk', visitors: 40 },
    ]);
  });

  it('is an error when any answer is not what Umami gives, and says nothing of it', async () => {
    answer = (url) => (url.pathname.endsWith('/pageviews') ? json(SERIES) : umami(url));
    expect(await loadSummary(ID, NOW)).toEqual({ status: 'error' });
    answer = (url) => (url.pathname.endsWith('/stats') ? json({ error: 'x' }, 500) : summary(url));
    expect(await loadSummary(ID, NOW)).toEqual({ status: 'error' });
  });

  it('asks nothing for a website id that is not an id, or when not configured', async () => {
    expect(await loadSummary('not-a-uuid', NOW)).toEqual({ status: 'error' });
    vi.stubEnv('UMAMI_API_KEY', '');
    expect(await loadSummary(ID, NOW)).toEqual({ status: 'not-configured' });
    expect(calls).toEqual([]);
  });
});
