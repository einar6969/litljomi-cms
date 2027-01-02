import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  tenant: null as Answer | null,
  queries: [] as { table: string; calls: [string, ...unknown[]][] }[],
  result: { status: 'error' } as unknown,
}));

const fake = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const query = { table, calls: [] as [string, ...unknown[]][] };
    state.queries.push(query);
    const chain = {
      select: () => chain,
      eq: (...a: unknown[]) => (query.calls.push(['eq', ...a]), chain),
      maybeSingle: async () => ({ data: null, error: null, ...state.tenant }),
    };
    return chain;
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));
const loadAnalytics = vi.hoisted(() => vi.fn(async () => state.result));
vi.mock('@/lib/analytics/umami', () => ({ loadAnalytics }));
// The match of a period's pages to published entries (ST-05), which the page makes too: here it is
// seen to be asked, with what; what it does is in top-pages.test.ts.
const titles = vi.hoisted(() => ({ calls: [] as unknown[][], answer: null as unknown }));
vi.mock('@/editor/server/top-pages', () => ({
  withPageTitles: vi.fn(async (...args: unknown[]) => {
    titles.calls.push(args);
    return titles.answer ?? args[2];
  }),
}));

// Decision 122.8: the events a module names. The real registry's modules name none yet, so a test says
// which slug does; every other helper of the registry is the real one.
const named = vi.hoisted(() => ({ bySlug: new Map<string, { events: { event: string; label: string }[] }>() }));
vi.mock('@/modules/registry', async (original) => ({
  ...(await original<typeof import('@/modules/registry')>()),
  getAnalyticsEvents: (slug: string) => named.bySlug.get(slug),
}));

const { GET } = await import('../analytics/data/route');
const { CONTACT_EVENTS } = await import('@/lib/analytics/range');
const { getAnalyticsWebsiteId, getModule } = await import('@/modules/registry');

// DLD is the tenant whose module names a website in Umami (decision 100); demo's names none.
const SLUG = 'dld';
const WEBSITE = getAnalyticsWebsiteId(SLUG)!;
const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const member = (slug = SLUG, status = 'active') => ({ data: { id: TENANT_ID, slug, name: 'Tenant', status } });
const DATA = { range: 7, totals: { visitors: 1, visits: 1, pageviews: 2 } };

const get = (query: string, slug = SLUG, headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }) =>
  GET(new Request(`http://localhost/t/${slug}/analytics/data${query}`, { headers }), { params: Promise.resolve({ tenant: slug }) });

beforeEach(() => {
  state.user = { id: 'u1' };
  state.queries = [];
  state.tenant = member();
  state.result = { status: 'ok', data: DATA };
  titles.calls = [];
  titles.answer = null;
  loadAnalytics.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('nothing may be fetched from the route itself');
    }),
  );
});

describe('the analytics route', () => {
  it("answers the figures of the tenant's own website, for the range asked, never stored", async () => {
    expect(WEBSITE).toMatch(/^[0-9a-f-]{36}$/);
    const response = await get('?dagar=7');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ status: 'ok', data: DATA });
    expect(loadAnalytics).toHaveBeenCalledTimes(1);
    expect(loadAnalytics).toHaveBeenCalledWith(WEBSITE, 7, expect.any(Date), expect.any(AbortSignal), CONTACT_EVENTS);
    expect(state.queries).toEqual([{ table: 'my_tenants', calls: [['eq', 'slug', SLUG]] }]);
  });

  it("hands the period's pages to the match with published entries, as the page does, and answers what comes back", async () => {
    const titled = { status: 'ok', data: { ...DATA, pages: [{ name: '/frettir/a', visitors: 3, title: 'Frétt' }] } };
    titles.answer = titled;
    const response = await get('?dagar=7');
    expect(await response.json()).toEqual(titled);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    // The editor's own client, the tenant resolved for the request, and its module: never the request's.
    expect(titles.calls).toEqual([[fake, { tenantId: TENANT_ID, module: getModule(SLUG) }, { status: 'ok', data: DATA }]]);
    expect(loadAnalytics).toHaveBeenCalledTimes(1);
  });

  it('makes no match for a read the browser has abandoned', async () => {
    const abandoned = new AbortController();
    loadAnalytics.mockImplementationOnce(async () => {
      abandoned.abort();
      return state.result;
    });
    await GET(new Request('http://localhost/t/dld/analytics/data?dagar=7', { headers: { 'sec-fetch-site': 'same-origin' }, signal: abandoned.signal }), { params: Promise.resolve({ tenant: SLUG }) });
    expect(titles.calls).toEqual([]);
  });

  it.each([
    ['7', 7],
    ['30', 30],
    ['90', 90],
    ['14', 30],
    ['', 30],
    ['7.0', 30],
  ])('reads ?dagar=%s as %i days', async (dagar, days) => {
    await get(`?dagar=${dagar}`);
    expect(loadAnalytics).toHaveBeenCalledWith(WEBSITE, days, expect.any(Date), expect.any(AbortSignal), CONTACT_EVENTS);
  });

  // Decision 122.8: a period read here counts the events the page counts, which are the module's.
  it("asks the loader for the events the tenant's module names, whatever the request says, and for the three contact actions where it names none", async () => {
    named.bySlug.set(SLUG, { events: [{ event: 'quote-started', label: 'Tilboðsferli hafið' }, { event: 'form-submit', label: 'Fyrirspurn send' }] });
    try {
      await get('?dagar=30&events=tel-click&event=evil');
      expect(loadAnalytics).toHaveBeenCalledWith(WEBSITE, 30, expect.any(Date), expect.any(AbortSignal), ['quote-started', 'form-submit']);
    } finally {
      named.bySlug.clear();
    }
    loadAnalytics.mockClear();
    await get('?dagar=30&events=quote-started');
    expect(loadAnalytics).toHaveBeenCalledWith(WEBSITE, 30, expect.any(Date), expect.any(AbortSignal), CONTACT_EVENTS);
  });

  it('reads nothing of the request but `dagar`: other parameters never reach the loader', async () => {
    await get('?dagar=90&websiteId=00000000-0000-4000-8000-000000000000&path=/x&referrer=evil&tenant=other&dagar=7');
    expect(loadAnalytics).toHaveBeenCalledTimes(1);
    // The first `dagar` counts; the website is the module's, whatever the query says.
    expect(loadAnalytics).toHaveBeenCalledWith(WEBSITE, 90, expect.any(Date), expect.any(AbortSignal), CONTACT_EVENTS);
  });

  it("stops reading when the browser abandons the request: the loader gets the request's own signal", async () => {
    const abandoned = new AbortController();
    await GET(new Request('http://localhost/t/dld/analytics/data?dagar=7', { headers: { 'sec-fetch-site': 'same-origin' }, signal: abandoned.signal }), { params: Promise.resolve({ tenant: SLUG }) });
    const signal = (loadAnalytics.mock.calls[0] as unknown[])[3] as AbortSignal;
    expect(signal.aborted).toBe(false);
    abandoned.abort();
    expect(signal.aborted).toBe(true);
  });

  it('says how long Umami took, as a duration only', async () => {
    const timing = (await get('?dagar=30')).headers.get('server-timing');
    expect(timing).toMatch(/^umami;dur=\d+(\.\d+)?$/);
  });

  it.each([
    ['error', { status: 'error' }],
    ['not-configured', { status: 'not-configured' }],
  ])('passes on "%s" as it is, with nothing else', async (_name, result) => {
    state.result = result;
    const response = await get('?dagar=30');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual(result);
  });

  it('answers 401 without a session, and asks Umami nothing', async () => {
    state.user = null;
    const response = await get('?dagar=7');
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.queries).toEqual([]);
    expect(loadAnalytics).not.toHaveBeenCalled();
  });

  it.each(['cross-site', 'same-site', 'none'])('answers 403 to a request another site started (%s), and asks Umami nothing', async (site) => {
    const response = await get('?dagar=7', SLUG, { 'sec-fetch-site': site });
    expect(response.status).toBe(403);
    expect(state.queries).toEqual([]);
    expect(loadAnalytics).not.toHaveBeenCalled();
  });

  it.each([
    // The registry maps the slug to a website, but the editor is not a member: my_tenants has no row.
    ['a tenant with a website whose editor is not a member', SLUG, { data: null }],
    ['a tenant that does not exist', 'no-such-tenant', { data: null }],
    ['a suspended tenant', SLUG, member(SLUG, 'suspended')],
    ['a tenant whose module names no website', 'demo', member('demo')],
    ['a slug of another form', 'DLD', member()],
  ])('answers 404 for %s, and asks Umami nothing', async (_name, slug, tenant) => {
    state.tenant = tenant;
    const response = await get('?dagar=7', slug);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(loadAnalytics).not.toHaveBeenCalled();
  });

  it('answers 500 for a database error, never its message, and asks Umami nothing', async () => {
    state.tenant = { data: null, error: { code: '42501', message: 'permission denied for view my_tenants' } };
    const response = await get('?dagar=7');
    expect(response.status).toBe(500);
    expect(await response.text()).not.toMatch(/permission|my_tenants|42501/);
    expect(loadAnalytics).not.toHaveBeenCalled();
  });
});
