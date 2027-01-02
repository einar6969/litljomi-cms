import { beforeEach, describe, expect, it, vi } from 'vitest';

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme', name: 'Acme', status: 'active' as 'active' | 'suspended' };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const original = (n: number) => `${TENANT.id}/${id(n)}/mynd.jpg`;
const thumb = (n: number) => `${TENANT.id}/${id(n)}/thumb.webp`;
const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  tenant_id: TENANT.id,
  original_path: original(n),
  thumb_path: thumb(n),
  default_alt: null,
  focal_x: null,
  focal_y: null,
  caption: null,
  ...over,
});
const sign = (path: string) => `https://signed/${path}?token=t`;

type Signed = { path: string | null; signedUrl: string; error: string | null };

const state = vi.hoisted(() => ({
  users: 0,
  user: { id: 'u1' } as { id: string } | null,
  tenant: { data: null as unknown, error: null as { code: string; message?: string } | null },
  list: { data: null as unknown, error: null as { code: string; message?: string } | null },
  queries: [] as { table: string; calls: unknown[][] }[],
  signs: [] as unknown[][],
  /** Paths Storage refuses to sign. */
  unsignable: new Set<string>(),
  signError: null as { message: string } | null,
  ensured: [] as string[],
  ensure: (async () => ({ ok: false, code: 'error' })) as (asset: { id: string; tenant_id: string }) => Promise<unknown>,
}));

vi.mock('@/editor/server/thumbnail', () => ({
  ensureThumbnail: vi.fn(async (_client: unknown, asset: { id: string; tenant_id: string; thumb_path: string | null }) => {
    if (asset.thumb_path !== null) return { ok: true, path: asset.thumb_path };
    state.ensured.push(asset.id);
    return state.ensure(asset);
  }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createEditorClient: vi.fn(async () => ({
    auth: { getUser: async () => (state.users++, { data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
    from(table: string) {
      const query = { table, calls: [] as unknown[][] };
      state.queries.push(query);
      const answer = table === 'my_tenants' ? state.tenant : state.list;
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in']) chain[method] = (...args: unknown[]) => (query.calls.push([method, ...args]), chain);
      chain.maybeSingle = async () => answer;
      chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(answer).then(resolve);
      return chain;
    },
    storage: {
      from: (bucket: string) => ({
        info: async () => ({ data: { contentType: 'image/jpeg' }, error: null }),
        createSignedUrls: async (paths: string[], seconds: number) => {
          state.signs.push([bucket, paths, seconds]);
          if (state.signError) return { data: null, error: state.signError };
          const data: Signed[] = paths.map((path) => (state.unsignable.has(path) ? { path, signedUrl: '', error: 'Object not found' } : { path, signedUrl: sign(path), error: null }));
          return { data, error: null };
        },
        createSignedUrl: async () => {
          throw new Error('previews are signed together');
        },
      }),
    },
  })),
}));

const { GET } = await import('../previews/route');
const get = (ids: string | null, slug = 'acme') =>
  GET(new Request(`http://localhost/t/${slug}/assets/previews${ids === null ? '' : `?ids=${ids}`}`), { params: Promise.resolve({ tenant: slug }) });

beforeEach(() => {
  state.users = 0;
  state.user = { id: 'u1' };
  state.tenant = { data: { ...TENANT }, error: null };
  // MD-13: the second file's own size in pixels, as the view holds it.
  state.list = { data: [row(1), row(2, { default_alt: 'Brauð', focal_x: 0.2, focal_y: 0.3, caption: 'Nýbakað', width: 1600, height: 1200 })], error: null };
  state.queries = [];
  state.signs = [];
  state.unsignable = new Set();
  state.signError = null;
  state.ensured = [];
  state.ensure = async () => ({ ok: false, code: 'error' });
});

describe('the previews route', () => {
  it("answers each of the tenant's files with its signed thumbnail, from one session check, one read and one signing", async () => {
    const response = await get(`${id(1)},${id(2)}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      [id(1)]: { url: sign(thumb(1)), thumbnail: true, defaultAlt: null, focalX: null, focalY: null, caption: null },
      [id(2)]: { url: sign(thumb(2)), thumbnail: true, defaultAlt: 'Brauð', focalX: 0.2, focalY: 0.3, caption: 'Nýbakað', width: 1600, height: 1200 },
    });
    expect(state.users).toBe(1);
    expect(state.queries).toEqual([
      { table: 'my_tenants', calls: [['select', 'id, slug, name, status'], ['eq', 'slug', 'acme']] },
      {
        table: 'asset_list',
        calls: [['select', 'id, tenant_id, original_path, thumb_path, default_alt, focal_x, focal_y, caption, width, height'], ['eq', 'tenant_id', TENANT.id], ['in', 'id', [id(1), id(2)]]],
      },
    ]);
    expect(state.signs).toEqual([['media-private', [thumb(1), thumb(2)], 600]]);
    expect(state.ensured).toEqual([]);
  });

  it('leaves out a file the editor cannot see (another tenant, unknown), and asks for a repeated one once', async () => {
    state.list = { data: [row(1)], error: null };
    const response = await get(`${id(1)},${id(9)},${id(1)}`);
    expect(response.status).toBe(200);
    expect(Object.keys((await response.json()) as object)).toEqual([id(1)]);
    expect(state.queries[1]!.calls.at(-1)).toEqual(['in', 'id', [id(1), id(9)]]);
    expect(state.signs).toEqual([['media-private', [thumb(1)], 600]]);
  });

  it('answers an empty map, and signs nothing, when none of the files is visible', async () => {
    state.list = { data: [], error: null };
    const response = await get(id(9));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
    expect(state.signs).toEqual([]);
  });

  it.each(['cross-site', 'same-site', 'none'])('answers 403 to a request another origin started (Sec-Fetch-Site: %s), before the session is asked', async (site) => {
    const request = new Request(`http://localhost/t/acme/assets/previews?ids=${id(1)}`, { headers: { 'sec-fetch-site': site } });
    const response = await GET(request, { params: Promise.resolve({ tenant: 'acme' }) });
    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.queries).toEqual([]);
    expect(state.signs).toEqual([]);
  });

  it('answers a request the page itself made (Sec-Fetch-Site: same-origin)', async () => {
    const request = new Request(`http://localhost/t/acme/assets/previews?ids=${id(9)}`, { headers: { 'sec-fetch-site': 'same-origin' } });
    expect((await GET(request, { params: Promise.resolve({ tenant: 'acme' }) })).status).toBe(200);
  });

  it('answers 401 without a session and reads nothing', async () => {
    state.user = null;
    const response = await get(id(1));
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.queries).toEqual([]);
    expect(state.signs).toEqual([]);
  });

  it('answers 404 for a tenant the editor is not a member of, a suspended one, or a slug of another form', async () => {
    state.tenant = { data: null, error: null };
    expect((await get(id(1))).status).toBe(404);
    state.tenant = { data: { ...TENANT, status: 'suspended' }, error: null };
    expect((await get(id(1))).status).toBe(404);
    expect((await get(id(1), 'Acme_')).status).toBe(404);
    expect(state.queries.map((q) => q.table)).toEqual(['my_tenants', 'my_tenants']);
    expect(state.signs).toEqual([]);
  });

  it.each([
    ['no ids', null],
    ['an empty list', ''],
    ['a malformed id', `${id(1)},x`],
    ['an upper-case id', '00000000-0000-4000-8000-0000000000A1'],
    ['an empty id among them', `${id(1)},`],
    ['more than 50 ids', Array.from({ length: 51 }, (_, i) => id(i + 1)).join(',')],
  ])('answers 400 for %s before checking anything', async (_name, ids) => {
    const response = await get(ids);
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(state.users).toBe(0);
    expect(state.queries).toEqual([]);
  });

  it('accepts 50 ids', async () => {
    state.list = { data: [], error: null };
    expect((await get(Array.from({ length: 50 }, (_, i) => id(i + 1)).join(','))).status).toBe(200);
  });

  it('makes the thumbnail of a file without one, at most three at a time, and signs it with the rest', async () => {
    state.list = { data: [row(1), ...[2, 3, 4, 5, 6].map((n) => row(n, { thumb_path: null }))], error: null };
    let running = 0;
    let most = 0;
    state.ensure = async (asset) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return { ok: true, path: `${asset.tenant_id}/${asset.id}/thumb.webp` };
    };
    const response = await get([1, 2, 3, 4, 5, 6].map(id).join(','));
    const body = (await response.json()) as Record<string, { url: string; thumbnail: boolean }>;
    expect(state.ensured.sort()).toEqual([2, 3, 4, 5, 6].map(id));
    expect(most).toBe(3);
    expect(state.signs).toEqual([['media-private', [1, 2, 3, 4, 5, 6].map(thumb), 600]]);
    for (const n of [1, 2, 3, 4, 5, 6]) expect(body[id(n)]).toMatchObject({ url: sign(thumb(n)), thumbnail: true });
  });

  it('shows a file by its original when its thumbnail cannot be made or signed, and leaves out one that cannot be signed at all', async () => {
    state.list = { data: [row(1), row(2, { thumb_path: null }), row(3), row(4, { thumb_path: null }), row(5, { thumb_path: null })], error: null };
    state.ensure = async (asset) => {
      if (asset.id === id(4)) throw new Error('decode');
      return { ok: false, code: 'error' };
    };
    state.unsignable = new Set([thumb(3), original(5)]);
    const response = await get([1, 2, 3, 4, 5].map(id).join(','));
    expect(await response.json()).toEqual({
      [id(1)]: { url: sign(thumb(1)), thumbnail: true, defaultAlt: null, focalX: null, focalY: null, caption: null },
      [id(2)]: { url: sign(original(2)), thumbnail: false, defaultAlt: null, focalX: null, focalY: null, caption: null },
      [id(3)]: { url: sign(original(3)), thumbnail: false, defaultAlt: null, focalX: null, focalY: null, caption: null },
      [id(4)]: { url: sign(original(4)), thumbnail: false, defaultAlt: null, focalX: null, focalY: null, caption: null },
    });
    expect(state.signs).toEqual([
      ['media-private', [thumb(1), thumb(3)], 600],
      ['media-private', [original(2), original(3), original(4), original(5)], 600],
    ]);
  });

  it('answers 500 with no message for a database error, and an empty map when Storage signs nothing', async () => {
    state.list = { data: null, error: { code: '42501', message: 'permission denied for view asset_list' } };
    const failed = await get(id(1));
    expect(failed.status).toBe(500);
    expect(failed.headers.get('cache-control')).toBe('private, no-store');
    expect(await failed.text()).not.toMatch(/permission|asset_list|42501/);
    state.tenant = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
    const tenantFailed = await get(id(1));
    expect(tenantFailed.status).toBe(500);
    expect(await tenantFailed.text()).not.toMatch(/statement|57014/);

    state.tenant = { data: { ...TENANT }, error: null };
    state.list = { data: [row(1)], error: null };
    state.signError = { message: 'storage is down' };
    const unsigned = await get(id(1));
    expect(unsigned.status).toBe(200);
    expect(await unsigned.text()).toBe('{}');
  });
});
