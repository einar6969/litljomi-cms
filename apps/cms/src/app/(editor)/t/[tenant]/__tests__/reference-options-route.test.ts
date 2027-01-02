import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };

const state = vi.hoisted(() => ({
  users: 0,
  user: { id: 'u1' } as { id: string } | null,
  tenant: null as Answer | null,
  list: null as Answer | null,
  refs: null as Answer | null,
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
      limit: async (...a: unknown[]) => (query.calls.push(['limit', ...a]), answer()),
      maybeSingle: async () => answer(),
    };
    return chain;
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));

const { GET } = await import('../reference-options/route');
const { getType } = await import('@/modules/registry');
const { MAX_REFERENCE_OPTIONS } = await import('@/editor/server/reference-options');

const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const SLUG = 'acme';
const row = (n: number) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, type: 'event', title: `Viðburður ${n}`, status: 'published', slug: `vidburdur-${n}`, preview_detail: null });
/** A row as the route answers it: its fact, and the file of its picture. */
const answered = (n: number, over: object = {}) => {
  const { preview_detail: detail, ...rest } = row(n);
  return { ...rest, detail, media: null, ...over };
};
const get = (types: string | null, slug = SLUG, more = '') =>
  GET(new Request(`http://localhost/t/${slug}/reference-options${types === null ? '' : `?types=${types}${more}`}`), { params: Promise.resolve({ tenant: slug }) });

beforeEach(() => {
  state.users = 0;
  state.user = { id: 'u1' };
  state.queries = [];
  state.refs = null;
  state.tenant = { data: { id: TENANT_ID, slug: SLUG, name: 'Acme', status: 'active' } };
  state.list = { data: [row(1), { ...row(2), title: null, status: 'draft' }] };
});

describe('the reference-options route', () => {
  it("lists the entries of the allowed types in the tenant of the address, archived left out, by title, never cached", async () => {
    const response = await get('event,news');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ options: [answered(1), answered(2, { title: null, status: 'draft' })], truncated: false, facets: [] });
    expect(state.users).toBe(1);
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'entry_list']);
    expect(state.queries[0]!.calls).toEqual([['eq', 'slug', SLUG]]);
    expect(state.queries[1]).toEqual({
      table: 'entry_list',
      columns: 'id, type, title, status, slug, preview_detail',
      calls: [
        ['eq', 'tenant_id', TENANT_ID],
        ['in', 'type', ['event', 'news']],
        ['is', 'archived_at', null],
        ['order', 'title_order', { ascending: true, nullsFirst: false }],
        ['order', 'id', { ascending: true }],
        ['limit', MAX_REFERENCE_OPTIONS + 1],
      ],
    });
  });

  it('names a single page by its label, whatever text it holds', async () => {
    state.tenant = { data: { id: TENANT_ID, slug: 'demo', name: 'Demo', status: 'active' } };
    state.list = { data: [{ ...row(1), type: 'site-info', title: 'a@b.example' }, row(2)] };
    const body = (await (await get('event,site-info', 'demo')).json()) as { options: { title: string }[] };
    expect(body.options.map((o) => o.title)).toEqual([getType('demo', 'site-info')!.label, 'Viðburður 2']);
  });

  it("gives each entry its type's picture and fact, read in the same tenant, and the labels the fact is made of", async () => {
    const media = '$."images"[0]."value"';
    state.tenant = { data: { id: TENANT_ID, slug: 'dld', name: 'DLD', status: 'active' } };
    state.list = { data: [{ ...row(1), type: 'project', preview_detail: 'Hönnun' }, { ...row(2), type: 'project', preview_detail: null }] };
    state.refs = { data: [{ entry_id: row(1).id, asset_id: 'a1', type: 'project', path: media }, { entry_id: row(2).id, asset_id: 'a2', type: 'project', path: '$."heroVideo"."still"' }] };
    const body = (await (await get('project', 'dld')).json()) as { options: unknown[]; facets: string[] };
    expect(body.options).toEqual([answered(1, { type: 'project', detail: 'Hönnun', media: 'a1' }), answered(2, { type: 'project' })]);
    expect(body.facets).toContain('Vöruhönnun');
    const refs = state.queries.find((q) => q.table === 'draft_asset_refs')!;
    expect(refs.calls).toEqual([['eq', 'tenant_id', TENANT_ID], ['in', 'type', ['project']], ['in', 'path', [media]], ['limit', 1000]]);
  });

  describe('the pictures of a searched page', () => {
    const media = '$."images"[0]."value"';
    const refs = () => state.queries.filter((q) => q.table === 'draft_asset_refs').map((q) => q.calls);
    const byIds = (ids: string[]) => [['eq', 'tenant_id', TENANT_ID], ['in', 'type', ['project']], ['in', 'path', [media]], ['in', 'entry_id', ids], ['limit', 1000]];
    beforeEach(() => {
      state.tenant = { data: { id: TENANT_ID, slug: 'dld', name: 'DLD', status: 'active' } };
      state.list = { data: [1, 2].map((n) => ({ ...row(n), type: 'project', preview_detail: n === 1 ? 'Hönnun' : 'Vöruhönnun' })) };
      state.refs = { data: [{ entry_id: row(1).id, asset_id: 'a1', type: 'project', path: media }] };
    });

    it.each([
      ['a search', '&q=a', [row(1).id, row(2).id]],
      ['a later page', '&page=2', [row(1).id, row(2).id]],
      ['a category, for those it keeps', `&facet=${encodeURIComponent('Hönnun')}`, [row(1).id]],
    ])('are read by the ids it found: %s', async (_name, ask, ids) => {
      const body = (await (await get('project', 'dld', ask)).json()) as { options: { media: string | null }[] };
      expect(refs()).toEqual([byIds(ids)]);
      expect(body.options[0]!.media).toBe('a1');
    });

    it('are asked for 100 at a time, which keeps the address well under 8 kB, and not at all when nothing is found', async () => {
      state.list = { data: Array.from({ length: 450 }, (_, i) => ({ ...row(i), type: 'project' })) };
      await get('project', 'dld', '&page=3');
      expect(refs().map((calls) => (calls.find(([, column]) => column === 'entry_id')![2] as string[]).length)).toEqual([100, 100, 100, 100, 50]);
      state.queries = [];
      state.list = { data: [] };
      await get('project', 'dld', '&q=ekkert');
      expect(refs()).toEqual([]);
    });

    it('are read by id for the first page too, when the type has more than one read gives', async () => {
      state.refs = { data: Array.from({ length: 1000 }, (_, i) => ({ entry_id: row(5000 + i).id, asset_id: 'x', type: 'project', path: media })) };
      await get('project', 'dld');
      expect(refs().map((calls) => calls.some(([, column]) => column === 'entry_id'))).toEqual([false, true]);
    });
  });

  it('lists the entries without pictures when those cannot be read', async () => {
    state.tenant = { data: { id: TENANT_ID, slug: 'dld', name: 'DLD', status: 'active' } };
    state.list = { data: [{ ...row(1), type: 'project' }] };
    state.refs = { error: { code: '57014' } };
    const response = await get('project', 'dld');
    expect(response.status).toBe(200);
    expect(((await response.json()) as { options: unknown[] }).options).toEqual([answered(1, { type: 'project' })]);
  });

  it('returns at most the limit and says when there were more', async () => {
    state.list = { data: Array.from({ length: MAX_REFERENCE_OPTIONS + 1 }, (_, i) => row(i)) };
    const body = (await (await get('event')).json()) as { options: unknown[]; truncated: boolean };
    expect(body.options.length).toBe(MAX_REFERENCE_OPTIONS);
    expect(body.truncated).toBe(true);
  });

  it('searches the title, the fact and the address for each word, as plain characters, and pages with the ones before', async () => {
    await get('event', SLUG, '&q=%20h%C3%B6fn%20%20100%25%20&page=2');
    expect(state.queries[1]!.calls).toEqual([
      ['eq', 'tenant_id', TENANT_ID],
      ['in', 'type', ['event']],
      ['is', 'archived_at', null],
      ['ilike', 'search_text', '%höfn%'],
      ['ilike', 'search_text', '%100\\%%'],
      ['order', 'title_order', { ascending: true, nullsFirst: false }],
      ['order', 'id', { ascending: true }],
      ['limit', 2 * MAX_REFERENCE_OPTIONS + 1],
    ]);
  });

  it('narrows by a whole label of the fact, not by a part of one', async () => {
    state.list = { data: [{ ...row(1), preview_detail: 'Hönnun, Skipulag' }, { ...row(2), preview_detail: 'Vöruhönnun' }] };
    const body = (await (await get('event', SLUG, `&facet=${encodeURIComponent('Hönnun')}`)).json()) as { options: { id: string }[] };
    expect(state.queries[1]!.calls).toContainEqual(['ilike', 'preview_detail', '%Hönnun%']);
    expect(body.options.map((o) => o.id)).toEqual([row(1).id]);
  });

  it('answers the entries asked for by id, of the same tenant and types, those in the trash left out', async () => {
    const response = await get('event', SLUG, `&ids=${row(1).id},${row(2).id}`);
    expect(response.status).toBe(200);
    expect(state.queries[1]!.calls.slice(0, 4)).toEqual([['eq', 'tenant_id', TENANT_ID], ['in', 'type', ['event']], ['is', 'archived_at', null], ['in', 'id', [row(1).id, row(2).id]]]);
  });

  it('says there are more on the last page, which fills what the Data API returns', async () => {
    state.list = { data: Array.from({ length: 1000 }, (_, i) => row(i)) };
    expect(((await (await get('event', SLUG, '&page=5')).json()) as { truncated: boolean }).truncated).toBe(true);
  });

  it.each([
    ['a page of none', '&page=0'],
    ['a page past the last', '&page=6'],
    ['a page that is no number', '&page=x'],
    ['a search too long', `&q=${'a'.repeat(201)}`],
    ['an id that is not canonical', `&ids=${row(1).id.toUpperCase().replace('8000', 'A000')}`],
    ['no ids', '&ids='],
    ['too many ids', `&ids=${Array.from({ length: 51 }, (_, i) => row(i).id).join(',')}`],
    ['ids beside a search', `&ids=${row(1).id}&q=a`],
  ])('answers 400 for %s before reading anything', async (_name, more) => {
    expect((await get('event', SLUG, more)).status).toBe(400);
    expect(state.queries).toEqual([]);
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
