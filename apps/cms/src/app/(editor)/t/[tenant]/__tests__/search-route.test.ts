// Universal search's route (search/route.ts and editor/server/search.ts): the query validated first,
// then the read route's checks (origin, session, tenant), and only then, with the editor's own session,
// the search of the tenant's entries (api.search_entries) beside that of its files, and one read of
// the hits' pictures; or, with nothing typed, the entries this editor saved last.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };

const state = vi.hoisted(() => ({
  users: 0,
  user: { id: 'u1' } as { id: string } | null,
  tenant: null as Answer | null,
  found: null as Answer | null,
  files: null as Answer | null,
  list: null as Answer | null,
  refs: null as Answer | null,
  module: true,
  rpcs: [] as { name: string; args: unknown }[],
  queries: [] as { table: string; columns: string; calls: [string, ...unknown[]][] }[],
}));

const fake = {
  auth: { getUser: async () => (state.users++, { data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  rpc(name: string, args: unknown) {
    state.rpcs.push({ name, args });
    const answer = Promise.resolve({ data: null, error: null, ...state.found });
    return Object.assign(answer, { abortSignal: () => answer });
  },
  from(table: string) {
    const query = { table, columns: '', calls: [] as [string, ...unknown[]][] };
    state.queries.push(query);
    const answer = () => ({ data: null, error: null, ...(table === 'my_tenants' ? state.tenant : table === 'draft_asset_refs' ? state.refs : table === 'asset_list' ? state.files : state.list) });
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
// What the friction record is told (SV-10): the kind and the reason, without the client.
const counted = vi.hoisted(() => [] as unknown[][]);
vi.mock('@/editor/server/friction', () => ({ recordFriction: (_client: unknown, ...pair: unknown[]) => void counted.push(pair) }));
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
  getType: (_slug: string, type: string) => ({
    name: type,
    preview: type === 'news' ? { media: 'cover' } : undefined,
    fields: {
      kind: { kind: 'select', options: [{ value: 'honnun', label: 'Hönnun' }, { value: 'annad', label: 'Annað' }] },
      parts: { kind: 'list', of: { kind: 'group', fields: { tags: { kind: 'list', of: { kind: 'select', options: [{ value: 'gardur', label: 'Garður' }, { value: 'annad', label: 'Annað efni' }] } } } } },
    },
  }),
}));
vi.mock('@litljomi/cms-schema', async (actual) => ({
  ...(await actual<object>()),
  previewMediaPath: (type: { preview?: { media?: string } }) => type.preview?.media ?? null,
}));

const { GET } = await import('../search/route');

const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const SLUG = 'acme';
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ask = (query: string, headers: Record<string, string> = {}) => GET(new Request(`http://localhost/t/${SLUG}/search${query}`, { headers }), { params: Promise.resolve({ tenant: SLUG }) });
const get = (q: string | null, headers: Record<string, string> = {}) => ask(q === null ? '' : `?q=${encodeURIComponent(q)}`, headers);
const found = (n: number, patch: object = {}) => ({ id: ID(n), type: 'news', slug: null, title: `Jól ${n}`, status: 'draft', first_published_at: null, archived_at: null, updated_at: '2026-12-01T00:00:00Z', in_title: true, snippet: null, ...patch });

beforeEach(() => {
  counted.length = 0;
  state.users = 0;
  state.user = { id: 'u1' };
  state.queries = [];
  state.module = true;
  state.tenant = { data: { id: TENANT_ID, slug: SLUG, name: 'Acme', status: 'active' } };
  state.rpcs = [];
  state.found = {
    data: [
      found(1, { title: 'Jólakveðja', status: 'published', slug: 'jolakvedja', first_published_at: '2026-12-01T00:00:00Z' }),
      found(2, { title: null, slug: 'uppkast', in_title: false, snippet: '… og gleðileg jól til allra' }),
      found(3, { type: 'notice', title: 'Jól', status: 'changed', first_published_at: '2026-12-01T00:00:00Z' }),
    ],
  };
  state.files = { data: [{ id: ID(8), filename: 'jol.jpg', kind: 'image' }, { id: ID(9), filename: 'jol.pdf', kind: 'document' }] };
  state.list = { data: [{ id: ID(1), type: 'news', title: 'Jólakveðja', status: 'published', slug: 'jolakvedja', first_published_at: '2026-12-01T00:00:00Z', archived_at: null }] };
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
    expect(state.rpcs).toEqual([]);
  });

  it.each(['?recent=1&q=j%C3%B3l', '?recent=1&q=', '?recent=0', '?recent=', '?q=j%C3%B3l&q=annar', '?recent=1&recent=1'])('refuses %s: one question at a time', async (query) => {
    expect((await ask(query)).status).toBe(400);
    expect(state.users).toBe(0);
  });

  it('refuses a request another site started, with 403, reading nothing', async () => {
    expect((await get('jól', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(state.users).toBe(0);
    expect(state.queries).toEqual([]);
  });

  it('refuses without a verified session, with 401, reading nothing', async () => {
    state.user = null;
    for (const query of ['?q=jol', '?recent=1']) expect((await ask(query)).status).toBe(401);
    expect(state.queries).toEqual([]);
    expect(state.rpcs).toEqual([]);
  });

  it.each([
    ['not the editor’s (or not there)', { data: null }],
    ['suspended', { data: { id: TENANT_ID, slug: SLUG, name: 'Acme', status: 'suspended' } }],
  ])('answers 404 for a tenant %s, and reads no entry', async (_name, tenant) => {
    state.tenant = tenant;
    for (const query of ['?q=jol', '?recent=1']) expect((await ask(query)).status).toBe(404);
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'my_tenants']);
    expect(state.rpcs).toEqual([]);
  });

  it("searches the entries of the module's types and the files of the tenant, one more than it shows", async () => {
    const response = await get(' jól ');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.rpcs).toEqual([{ name: 'search_entries', args: { p_tenant_id: TENANT_ID, p_types: ['news', 'about', 'notice'], p_query: 'jól', p_limit: 9 } }]);
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'asset_list', 'draft_asset_refs']);
    expect(state.queries[1]).toEqual({
      table: 'asset_list',
      columns: 'id, filename:name, kind',
      calls: [
        ['eq', 'tenant_id', TENANT_ID],
        ['is', 'archived_at', null],
        ['ilike', 'search_text', '%jól%'],
        ['order', 'created_at', { ascending: false }],
        ['order', 'id', { ascending: true }],
        ['limit', 6],
        ['abortSignal'],
      ],
    });
  });

  it("searches the LIKE wildcards in the files as themselves; the entries' search takes the text as it is", async () => {
    await get('50%_af');
    expect(state.queries[1]!.calls).toContainEqual(['ilike', 'search_text', '%50\\%\\_af%']);
    expect(state.rpcs[0]!.args).toMatchObject({ p_query: '50%_af' });
  });

  it("answers each hit with its type's name, status, editor address, picture and line, and each file with its address in the library", async () => {
    expect(await (await get('jól')).json()).toEqual({
      hits: [
        { id: ID(1), type: 'news', typeLabel: 'Fréttir', title: 'Jólakveðja', status: 'published', href: `/t/${SLUG}/news/jolakvedja`, thumb: 'cover', pictured: true, snippet: null },
        { id: ID(2), type: 'news', typeLabel: 'Fréttir', title: null, status: 'draft', href: `/t/${SLUG}/news/${ID(2)}`, thumb: null, pictured: true, snippet: '… og gleðileg jól til allra' },
        { id: ID(3), type: 'notice', typeLabel: null, title: 'Jól', status: 'changed', href: `/t/${SLUG}/notice/${ID(3)}`, thumb: null, pictured: false, snippet: null },
      ],
      more: false,
      files: [
        { id: ID(8), filename: 'jol.jpg', kind: 'image', href: `/t/${SLUG}/assets?file=${ID(8)}` },
        { id: ID(9), filename: 'jol.pdf', kind: 'document', href: `/t/${SLUG}/assets?file=${ID(9)}` },
      ],
      moreFiles: false,
    });
    expect(state.queries[2]!.calls).toEqual([
      ['eq', 'tenant_id', TENANT_ID],
      ['in', 'entry_id', [ID(1), ID(2)]],
      ['order', 'asset_id'],
      ['abortSignal'],
    ]);
  });

  it('names a single page by its name in the navigation, whatever text it holds', async () => {
    state.found = { data: [found(1, { type: 'about', title: null }), found(2, { type: 'about', title: 'Sagan' }), found(3, { title: ' ' })] };
    const { hits } = (await (await get('sagan')).json()) as { hits: { title: string | null }[] };
    expect(hits.map((h) => h.title)).toEqual(['Um okkur', 'Um okkur', null]);
  });

  it("shows what was found in a single page's first text, which is not its name, cut as the database cuts a line", async () => {
    const long = `${'orð '.repeat(40)}sagan okkar ${'meira '.repeat(40)}`.trim();
    const text = (n: number, title: string) => found(n, { type: 'about', title });
    state.found = { data: [text(1, 'Sagan okkar'), text(2, long), text(3, `${'x'.repeat(90)}sagan${'y'.repeat(200)}`), found(4, { title: 'Sagan' })] };
    const { hits } = (await (await get('sagan')).json()) as { hits: { snippet: string | null }[] };
    const [whole, cut, unbroken, titled] = hits.map((h) => h.snippet);
    expect([whole, unbroken, titled]).toEqual(['Sagan okkar', `…${'x'.repeat(60)}sagan${'y'.repeat(93)}…`, null]);
    expect(cut).toMatch(/^…(orð )+sagan okkar( meira)+…$/);
    expect(cut!.length).toBeLessThanOrEqual(160);
    expect(cut!.indexOf('sagan')).toBeLessThanOrEqual(61);
  });

  it("shows no such line where the single page's name holds what was asked for too", async () => {
    state.found = { data: [found(1, { type: 'about', title: 'Meira um okkur' })] };
    const { hits } = (await (await get('okkur')).json()) as { hits: { title: string; snippet: string | null }[] };
    expect(hits.map((h) => [h.title, h.snippet])).toEqual([['Um okkur', null]]);
  });

  it('shows no such line for the entries saved last, where nothing was asked for', async () => {
    state.list = { data: [found(1, { type: 'about', title: 'Sagan' })] };
    const { hits } = (await (await ask('?recent=1')).json()) as { hits: { title: string; snippet: string | null }[] };
    expect(hits.map((h) => [h.title, h.snippet])).toEqual([['Um okkur', null]]);
  });

  it('shows eight entries and five files, and says that there are more', async () => {
    state.found = { data: Array.from({ length: 9 }, (_, i) => found(i + 1)) };
    state.files = { data: Array.from({ length: 6 }, (_, i) => ({ id: ID(20 + i), filename: `f${i}.jpg`, kind: 'image' })) };
    const answer = (await (await get('jól')).json()) as { hits: unknown[]; files: unknown[]; more: boolean; moreFiles: boolean };
    expect([answer.hits.length, answer.more, answer.files.length, answer.moreFiles]).toEqual([8, true, 5, true]);
  });

  it("shows a choice's name where the line is exactly its stored value, in a list and a group too, and never guesses between two", async () => {
    const line = (n: number, snippet: string) => found(n, { in_title: false, snippet });
    state.found = { data: [line(1, 'honnun'), line(2, 'gardur'), line(3, 'annad'), line(4, 'honnun og fleira')] };
    const { hits } = (await (await get('nn')).json()) as { hits: { snippet: string }[] };
    expect(hits.map((h) => h.snippet)).toEqual(['Hönnun', 'Garður', 'annad', 'honnun og fleira']);
  });

  it('reads no pictures when no hit has a picture, and keeps the hits when that read fails', async () => {
    state.found = { data: [found(3, { type: 'notice' })] };
    await get('jól');
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'asset_list']);

    state.found = { data: [found(1)] };
    state.refs = { error: { code: '42501', message: 'secret detail' } };
    expect((await (await get('jól')).json()) as unknown).toMatchObject({ hits: [{ id: ID(1), thumb: null }] });
  });

  it.each(['found', 'files'] as const)('answers 500 with no detail, and no half of an answer, when the search of the %s fails', async (which) => {
    state[which] = { error: { code: '42501', message: 'secret database detail' } };
    const response = await get('jól');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'error' });
  });

  it('answers the entries this editor saved last, by the verified session alone, five, outside the trash', async () => {
    const response = await ask('?recent=1');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      hits: [{ id: ID(1), type: 'news', typeLabel: 'Fréttir', title: 'Jólakveðja', status: 'published', href: `/t/${SLUG}/news/jolakvedja`, thumb: 'cover', pictured: true, snippet: null }],
    });
    expect(state.rpcs).toEqual([]);
    expect(state.users).toBe(1);
    expect(state.queries[1]).toEqual({
      table: 'entry_list',
      columns: 'id, type, title, status, slug, first_published_at, archived_at',
      calls: [
        ['eq', 'tenant_id', TENANT_ID],
        ['eq', 'updated_by', 'u1'],
        ['is', 'archived_at', null],
        ['in', 'type', ['news', 'about', 'notice']],
        ['order', 'updated_at', { ascending: false }],
        ['order', 'id', { ascending: true }],
        ['limit', 5],
        ['abortSignal'],
      ],
    });
  });

  it('counts a search that finds neither an entry nor a file, without the question; not the last entries, nor one that found something (SV-10)', async () => {
    await get('jól');
    state.found = { data: [] };
    await get('jól');
    state.list = { data: [] };
    await ask('?recent=1');
    expect(counted).toEqual([]);
    state.files = { data: [] };
    expect(await (await get('leyndarmál')).json()).toMatchObject({ hits: [], files: [] });
    expect(counted).toEqual([['search_empty', 'none']]);
  });

  it('counts no search the browser has left', async () => {
    state.found = state.files = { data: [] };
    const gone = new AbortController();
    gone.abort();
    await GET(new Request(`http://localhost/t/${SLUG}/search?q=abc`, { signal: gone.signal }), { params: Promise.resolve({ tenant: SLUG }) });
    expect(counted).toEqual([]);
  });

  it('answers 500 when the last entries cannot be read', async () => {
    state.list = { error: { code: '42501', message: 'secret' } };
    expect((await ask('?recent=1')).status).toBe(500);
  });

  it('for a tenant without a module, answers its files and no entries', async () => {
    state.module = false;
    expect(await (await get('jól')).json()).toMatchObject({ hits: [], more: false, files: [{ id: ID(8) }, { id: ID(9) }] });
    expect(await (await ask('?recent=1')).json()).toEqual({ hits: [] });
    expect(state.rpcs).toEqual([]);
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'asset_list', 'my_tenants']);
  });
});
