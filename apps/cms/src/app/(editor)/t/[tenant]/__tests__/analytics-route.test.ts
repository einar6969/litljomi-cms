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

const { GET } = await import('../tolfraedi/gogn/route');
const { getAnalyticsWebsiteId } = await import('@/modules/registry');

// DLD is the tenant whose module names a website in Umami (decision 100); demo's names none.
const SLUG = 'dld';
const WEBSITE = getAnalyticsWebsiteId(SLUG)!;
const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const member = (slug = SLUG, status = 'active') => ({ data: { id: TENANT_ID, slug, name: 'Tenant', status } });
const DATA = { range: 7, totals: { visitors: 1, visits: 1, pageviews: 2 } };

const get = (query: string, slug = SLUG, headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }) =>
  GET(new Request(`http://localhost/t/${slug}/tolfraedi/gogn${query}`, { headers }), { params: Promise.resolve({ tenant: slug }) });

beforeEach(() => {
  state.user = { id: 'u1' };
  state.queries = [];
  state.tenant = member();
  state.result = { status: 'ok', data: DATA };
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
    expect(loadAnalytics).toHaveBeenCalledWith(WEBSITE, 7, expect.any(Date), expect.any(AbortSignal));
    expect(state.queries).toEqual([{ table: 'my_tenants', calls: [['eq', 'slug', SLUG]] }]);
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
    expect(loadAnalytics).toHaveBeenCalledWith(WEBSITE, days, expect.any(Date), expect.any(AbortSignal));
  });

  it('reads nothing of the request but `dagar`: other parameters never reach the loader', async () => {
    await get('?dagar=90&websiteId=00000000-0000-4000-8000-000000000000&path=/x&referrer=evil&tenant=other&dagar=7');
    expect(loadAnalytics).toHaveBeenCalledTimes(1);
    // The first `dagar` counts; the website is the module's, whatever the query says.
    expect(loadAnalytics).toHaveBeenCalledWith(WEBSITE, 90, expect.any(Date), expect.any(AbortSignal));
  });

  it("stops reading when the browser abandons the request: the loader gets the request's own signal", async () => {
    const abandoned = new AbortController();
    await GET(new Request('http://localhost/t/dld/tolfraedi/gogn?dagar=7', { headers: { 'sec-fetch-site': 'same-origin' }, signal: abandoned.signal }), { params: Promise.resolve({ tenant: SLUG }) });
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
