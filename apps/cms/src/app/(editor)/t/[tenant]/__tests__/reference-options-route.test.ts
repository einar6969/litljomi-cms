import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };

const state = vi.hoisted(() => ({
  users: 0,
  user: { id: 'u1' } as { id: string } | null,
  tenant: null as Answer | null,
  list: null as Answer | null,
  queries: [] as { table: string; columns: string; calls: [string, ...unknown[]][] }[],
}));

const fake = {
  auth: { getUser: async () => (state.users++, { data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const query = { table, columns: '', calls: [] as [string, ...unknown[]][] };
    state.queries.push(query);
    const answer = () => ({ data: null, error: null, ...(table === 'my_tenants' ? state.tenant : state.list) });
    const chain = {
      select: (columns: string) => ((query.columns = columns), chain),
      eq: (...a: unknown[]) => (query.calls.push(['eq', ...a]), chain),
      in: (...a: unknown[]) => (query.calls.push(['in', ...a]), chain),
      is: (...a: unknown[]) => (query.calls.push(['is', ...a]), chain),
      order: (...a: unknown[]) => (query.calls.push(['order', ...a]), chain),
      limit: async (...a: unknown[]) => (query.calls.push(['limit', ...a]), answer()),
      maybeSingle: async () => answer(),
    };
    return chain;
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));

const { GET } = await import('../reference-options/route');
const { MAX_REFERENCE_OPTIONS } = await import('@/editor/server/reference-options');

const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const SLUG = 'acme';
const row = (n: number) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, type: 'event', title: `Viðburður ${n}`, status: 'published' });
const get = (types: string | null, slug = SLUG) =>
  GET(new Request(`http://localhost/t/${slug}/reference-options${types === null ? '' : `?types=${types}`}`), { params: Promise.resolve({ tenant: slug }) });

beforeEach(() => {
  state.users = 0;
  state.user = { id: 'u1' };
  state.queries = [];
  state.tenant = { data: { id: TENANT_ID, slug: SLUG, name: 'Acme', status: 'active' } };
  state.list = { data: [row(1), { ...row(2), title: null, status: 'draft' }] };
});

describe('the reference-options route', () => {
  it("lists the entries of the allowed types in the tenant of the address, archived left out, by title, never cached", async () => {
    const response = await get('event,news');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ options: [row(1), { ...row(2), title: null, status: 'draft' }], truncated: false });
    expect(state.users).toBe(1);
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'entry_list']);
    expect(state.queries[0]!.calls).toEqual([['eq', 'slug', SLUG]]);
    expect(state.queries[1]).toEqual({
      table: 'entry_list',
      columns: 'id, type, title, status',
      calls: [
        ['eq', 'tenant_id', TENANT_ID],
        ['in', 'type', ['event', 'news']],
        ['is', 'archived_at', null],
        ['order', 'title', { ascending: true, nullsFirst: false }],
        ['order', 'id', { ascending: true }],
        ['limit', MAX_REFERENCE_OPTIONS + 1],
      ],
    });
  });

  it('returns at most the limit and says when there were more', async () => {
    state.list = { data: Array.from({ length: MAX_REFERENCE_OPTIONS + 1 }, (_, i) => row(i)) };
    const body = (await (await get('event')).json()) as { options: unknown[]; truncated: boolean };
    expect(body.options.length).toBe(MAX_REFERENCE_OPTIONS);
    expect(body.truncated).toBe(true);
  });

  it('answers 404 for a tenant the editor is not a member of, or one that is suspended, and lists nothing', async () => {
    state.tenant = { data: null };
    expect((await get('event')).status).toBe(404);
    state.tenant = { data: { id: TENANT_ID, slug: SLUG, name: 'Acme', status: 'suspended' } };
    const response = await get('event');
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'my_tenants']);
  });

  it('answers 401 without a session and reads nothing', async () => {
    state.user = null;
    expect((await get('event')).status).toBe(401);
    expect(state.queries).toEqual([]);
  });

  it('answers 500 for a database error, never its message', async () => {
    state.list = { data: null, error: { code: '42501', message: 'permission denied for view entry_list' } };
    const response = await get('event');
    expect(response.status).toBe(500);
    expect(await response.text()).not.toMatch(/permission|entry_list|42501/);
  });

  it.each([
    ['no types', null],
    ['an empty list', ''],
    ['a type that is not a kebab name', 'Event'],
    ['an empty type among them', 'event,'],
    ['a type that is too long', 'a'.repeat(101)],
    ['too many types', Array.from({ length: 21 }, (_, i) => `t${i}`).join(',')],
  ])('answers 400 for %s before reading anything', async (_name, types) => {
    const response = await get(types);
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.users).toBe(0);
    expect(state.queries).toEqual([]);
  });
});
