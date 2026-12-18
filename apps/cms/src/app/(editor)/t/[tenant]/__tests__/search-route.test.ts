// Universal search's route (search/route.ts and editor/server/search.ts): the query validated first,
// then the read route's checks (origin, session, tenant), and only then one title search of the
// tenant's entries with the editor's own session, and one read of the hits' pictures.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };

const state = vi.hoisted(() => ({
  users: 0,
  user: { id: 'u1' } as { id: string } | null,
  tenant: null as Answer | null,
  list: null as Answer | null,
  refs: null as Answer | null,
  module: true,
  queries: [] as { table: string; columns: string; calls: [string, ...unknown[]][] }[],
}));

const fake = {
  auth: { getUser: async () => (state.users++, { data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const query = { table, columns: '', calls: [] as [string, ...unknown[]][] };
    state.queries.push(query);
    const answer = () => ({ data: null, error: null, ...(table === 'my_tenants' ? state.tenant : table === 'draft_asset_refs' ? state.refs : state.list) });
    const chain = {
      select: (columns: string) => ((query.columns = columns), chain),
      eq: (...a: unknown[]) => (query.calls.push(['eq', ...a]), chain),
      in: (...a: unknown[]) => (query.calls.push(['in', ...a]), chain),
      is: (...a: unknown[]) => (query.calls.push(['is', ...a]), chain),
      ilike: (...a: unknown[]) => (query.calls.push(['ilike', ...a]), chain),
      order: (...a: unknown[]) => (query.calls.push(['order', ...a]), chain),
      limit: (...a: unknown[]) => (query.calls.push(['limit', ...a]), chain),
      abortSignal: () => (query.calls.push(['abortSignal']), chain),
      maybeSingle: async () => answer(),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(answer()).then(resolve, reject),
    };
    return chain;
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));
vi.mock('@/modules/registry', () => ({
  getModule: () =>
    state.module
      ? {
          structure: [
            { type: 'news', label: 'Fréttir' },
            { type: 'about', label: 'Um okkur', singleton: true },
          ],
          types: [{ name: 'news' }, { name: 'about' }, { name: 'notice' }],
        }
      : undefined,
  getType: (_slug: string, type: string) => ({ name: type, preview: type === 'news' ? { media: 'cover' } : undefined }),
}));
vi.mock('@litljomi/cms-schema', async (actual) => ({
  ...(await actual<object>()),
  previewMediaPath: (type: { preview?: { media?: string } }) => type.preview?.media ?? null,
}));

const { GET } = await import('../search/route');

const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const SLUG = 'acme';
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const get = (q: string | null, headers: Record<string, string> = {}) =>
  GET(new Request(`http://localhost/t/${SLUG}/search${q === null ? '' : `?q=${encodeURIComponent(q)}`}`, { headers }), { params: Promise.resolve({ tenant: SLUG }) });

beforeEach(() => {
  state.users = 0;
  state.user = { id: 'u1' };
  state.queries = [];
  state.module = true;
  state.tenant = { data: { id: TENANT_ID, slug: SLUG, name: 'Acme', status: 'active' } };
  state.list = {
    data: [
      { id: ID(1), type: 'news', title: 'Jólakveðja', status: 'published', slug: 'jolakvedja', first_published_at: '2026-12-01T00:00:00Z', archived_at: null },
      { id: ID(2), type: 'news', title: null, status: 'draft', slug: 'uppkast', first_published_at: null, archived_at: null },
      { id: ID(3), type: 'notice', title: 'Jól', status: 'changed', slug: null, first_published_at: '2026-12-01T00:00:00Z', archived_at: null },
    ],
  };
  state.refs = { data: [{ entry_id: ID(1), asset_id: 'body', type: 'news', path: 'body' }, { entry_id: ID(1), asset_id: 'cover', type: 'news', path: 'cover' }] };
});

describe('the search route', () => {
  it.each([
    ['no query', null],
    ['one character', 'a'],
    ['one character in spaces', '  a  '],
    ['more than 200', 'a'.repeat(201)],
  ])('refuses %s with 400, before the session is asked or anything read', async (_name, q) => {
    const response = await get(q);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid' });
    expect(state.users).toBe(0);
    expect(state.queries).toEqual([]);
  });

  it('refuses a request another site started, with 403, reading nothing', async () => {
    expect((await get('jól', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(state.users).toBe(0);
    expect(state.queries).toEqual([]);
  });

  it('refuses without a verified session, with 401, reading nothing', async () => {
    state.user = null;
    expect((await get('jól')).status).toBe(401);
    expect(state.queries).toEqual([]);
  });

  it.each([
    ['not the editor’s (or not there)', { data: null }],
    ['suspended', { data: { id: TENANT_ID, slug: SLUG, name: 'Acme', status: 'suspended' } }],
  ])('answers 404 for a tenant %s, and reads no entry', async (_name, tenant) => {
    state.tenant = tenant;
    expect((await get('jól')).status).toBe(404);
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants']);
  });

  it("searches the titles of the module's types in the tenant, not the trash, newest change first, eight", async () => {
    const response = await get(' jól ');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'entry_list', 'draft_asset_refs']);
    expect(state.queries[1]).toEqual({
      table: 'entry_list',
      columns: 'id, type, title, status, slug, first_published_at, archived_at',
      calls: [
        ['eq', 'tenant_id', TENANT_ID],
        ['is', 'archived_at', null],
        ['in', 'type', ['news', 'about', 'notice']],
        ['ilike', 'title', '%jól%'],
        ['order', 'updated_at', { ascending: false }],
        ['limit', 8],
        ['abortSignal'],
      ],
    });
  });

  it('searches the LIKE wildcards as themselves', async () => {
    await get('50%_af');
    expect(state.queries[1]!.calls).toContainEqual(['ilike', 'title', '%50\\%\\_af%']);
  });

  it("answers each hit with its type's name, status and editor address, and the first picture at its type's path", async () => {
    const { hits } = (await (await get('jól')).json()) as { hits: unknown[] };
    expect(hits).toEqual([
      { id: ID(1), type: 'news', typeLabel: 'Fréttir', title: 'Jólakveðja', status: 'published', href: `/t/${SLUG}/news/jolakvedja`, thumb: 'cover', pictured: true },
      { id: ID(2), type: 'news', typeLabel: 'Fréttir', title: null, status: 'draft', href: `/t/${SLUG}/news/${ID(2)}`, thumb: null, pictured: true },
      { id: ID(3), type: 'notice', typeLabel: null, title: 'Jól', status: 'changed', href: `/t/${SLUG}/notice/${ID(3)}`, thumb: null, pictured: false },
    ]);
    expect(state.queries[2]!.calls).toEqual([
      ['eq', 'tenant_id', TENANT_ID],
      ['in', 'entry_id', [ID(1), ID(2)]],
      ['order', 'asset_id'],
    ]);
  });

  it('reads no pictures when no hit has a picture, and keeps the hits when that read fails', async () => {
    state.list = { data: [{ id: ID(3), type: 'notice', title: 'Jól', status: 'changed', slug: null, first_published_at: null, archived_at: null }] };
    await get('jól');
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'entry_list']);

    state.queries = [];
    state.list = { data: [{ id: ID(1), type: 'news', title: 'Jól', status: 'draft', slug: null, first_published_at: null, archived_at: null }] };
    state.refs = { error: { code: '42501', message: 'secret detail' } };
    expect((await (await get('jól')).json()) as unknown).toMatchObject({ hits: [{ id: ID(1), thumb: null }] });
  });

  it('answers 500 with no detail when the search fails', async () => {
    state.list = { error: { code: '42501', message: 'secret database detail' } };
    const response = await get('jól');
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('secret');
  });

  it('answers no hits for a tenant without a module', async () => {
    state.module = false;
    expect(await (await get('jól')).json()).toEqual({ hits: [] });
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants']);
  });
});
