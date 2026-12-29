// The exit endpoint (t/[tenant]/save-draft; WR-13, spec §5.5): what it refuses and before what, that only the
// fields named are changed in the draft at the very version named, and that the save is the autosave's own.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineType, text } from '@litljomi/cms-schema';

type Row = Record<string, unknown>;
const TENANT = '00000000-0000-4000-8000-0000000000f1';
const OTHER_TENANT = '00000000-0000-4000-8000-0000000000f2';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';

const state = vi.hoisted(() => ({ clients: 0, reads: [] as string[], user: null as { id: string } | null, tenant: null as Record<string, unknown> | null, entry: null as Record<string, unknown> | null, draft: null as Record<string, unknown> | null, answer: {} as Record<string, unknown>, saves: [] as { name: string; args: Record<string, unknown> }[] }));
const client = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    state.reads.push(table);
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: table === 'my_tenants' ? state.tenant : state.entry, error: null }) };
    return chain;
  },
  async rpc(name: string, args: Row) {
    if (name === 'entry_detail_by_id') return { data: state.draft, error: null, status: 200 };
    if (name !== 'set_slug') state.saves.push({ name, args });
    return { data: 4, error: null, status: 200, ...state.answer };
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => (state.clients++, client)) }));
const TYPE = defineType({ name: 'sign', version: 2, label: 'Sign', fields: { title: text({ label: 'Title', required: true }), body: text({ label: 'Body' }), note: text({ label: 'Note' }) }, preview: { title: 'title' }, orderBy: 'title', transforms: { 1: (data) => data } });
vi.mock('@/modules/registry', () => ({ getType: () => TYPE, getModule: () => ({ structure: [] }) }));
const { POST } = await import('../save-draft/route');
const { createDraftIn, saveDraft } = await import('@/editor/server/save-draft');

const OWN = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
const body = (over: Row = {}) => ({ user: USER, schemaVersion: 2, entry: { id: ENTRY, expectedVersion: 3 }, set: { title: 'Nýtt' }, unset: [], ...over });
const post = (sent: unknown = body(), headers: Record<string, string> = OWN) =>
  POST(new Request('https://cms.example.is/t/acme/save-draft', { method: 'POST', headers: { host: 'cms.example.is', ...headers }, body: typeof sent === 'string' ? sent : JSON.stringify(sent) }), { params: Promise.resolve({ tenant: 'acme' }) });

beforeEach(() => {
  state.clients = 0;
  state.reads = [];
  state.saves = [];
  state.answer = {};
  state.user = { id: USER };
  state.tenant = { id: TENANT, slug: 'acme', name: 'Acme', status: 'active' };
  state.entry = { id: ENTRY, tenant_id: TENANT, type: 'sign', slug: null };
  state.draft = { tenant_id: TENANT, type: 'sign', data: { title: 'Upphaf', body: 'Texti', note: 'x' }, schema_version: 2, draft_version: 3 };
});

describe('what it refuses', () => {
  // The Guarantee of §5.5. The proxy (src/proxy.ts) runs before any route and asks for the session itself.
  it('a cross-origin and a same-site request, as an entry\'s save or a first one, get 403 from the route, which then reads and writes nothing (the proxy, which runs before it, is not covered here)', async () => {
    const create = { user: USER, schemaVersion: 2, create: { type: 'sign', key: ENTRY }, set: { title: 'Nýtt' } };
    for (const site of ['cross-site', 'same-site']) {
      for (const sent of [body(), create]) {
        const response = await post(sent, { ...OWN, 'sec-fetch-site': site, origin: 'https://annad.example.is' });
        expect([response.status, await response.json()], site).toEqual([403, { error: 'forbidden' }]);
      }
    }
    expect([state.clients, state.reads, state.saves]).toEqual([0, [], []]);
  });

  const { 'content-type': json } = OWN;
  it.each([
    ['another site', { 'sec-fetch-site': 'cross-site' }],
    ['another subdomain, whatever origin it names', { 'sec-fetch-site': 'same-site', origin: 'https://cms.example.is' }],
    ['a navigation', { 'sec-fetch-site': 'none' }],
    ['neither header', {}],
    ['another origin, without the first header', { origin: 'https://evil.example.is' }],
    ['the same host on another port', { origin: 'https://cms.example.is:8443' }],
    ['an origin that is none', { origin: 'null' }],
  ] as [string, Record<string, string>][])('a request from %s: 403, before anything is asked', async (_name, headers) => {
    const response = await post(body(), { 'content-type': json, ...headers });
    expect([response.status, state.clients, state.saves]).toEqual([403, 0, []]);
  });

  it('an older browser that names the CMS\'s own origin is let in, behind a proxy too', async () => {
    expect((await post(body(), { 'content-type': json, origin: 'https://cms.example.is' })).status).toBe(200);
    expect((await post(body(), { 'content-type': json, host: '127.0.0.1:3100', 'x-forwarded-host': 'cms.example.is', origin: 'https://cms.example.is' })).status).toBe(200);
  });

  it('anything but JSON: a form or plain text, which another site could send without asking first', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', '', 'text/plain; application/json']) {
      expect((await post(body(), { ...OWN, 'content-type': type })).status, type).toBe(400);
    }
    expect((await post(body(), { ...OWN, 'content-type': 'application/json; charset=utf-8' })).status).toBe(200);
  });

  it('more than 64 KB, by what is read and not by what its length says', async () => {
    const large = JSON.stringify(body({ set: { title: 'x'.repeat(64 * 1024) } }));
    expect((await post(large)).status).toBe(413);
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({ pull: (c) => ((pulled += 1), c.enqueue(new Uint8Array(16 * 1024).fill(32))) });
    const request = new Request('https://cms.example.is/t/acme/save-draft', { method: 'POST', headers: { ...OWN, 'content-length': '10' }, body: endless, duplex: 'half' } as RequestInit);
    expect((await POST(request, { params: Promise.resolve({ tenant: 'acme' }) })).status).toBe(413);
    expect(pulled).toBeLessThan(10);
    expect(state.clients).toBe(0);
  });

  it('a body of another shape, before the session is asked', async () => {
    const { user: _user, ...nameless } = body();
    for (const sent of ['{', '[]', 'null', nameless, body({ user: 'x' }), body({ schemaVersion: undefined }), body({ entry: { id: 'x', expectedVersion: 3 } }), body({ entry: { id: ENTRY, expectedVersion: 0 } }), body({ entry: { id: ENTRY, expectedVersion: 3, over: 'yes' } }), body({ set: [] }), body({ set: { 'a b': 1 } }), body({ unset: [1] }), body({ unset: Array(201).fill('a') }), body({ tenant: OTHER_TENANT })]) {
      expect((await post(sent)).status, JSON.stringify(sent)).toBe(400);
    }
    expect(state.clients).toBe(0);
  });

  it('no session, and a session of another user than the form was opened for: 401, before anything is read', async () => {
    for (const user of [null, { id: '00000000-0000-4000-8000-0000000000b2' }]) {
      state.user = user;
      expect((await post()).status).toBe(401);
    }
    expect([state.reads, state.saves]).toEqual([[], []]);
  });

  it('a tenant that is not the editor\'s or is suspended, an entry that is not there, and one of another tenant than the address: the same 404', async () => {
    const cases: (() => void)[] = [
      () => (state.tenant = null),
      () => (state.tenant = { ...state.tenant, status: 'suspended' }),
      () => (state.entry = null),
      () => (state.tenant = { ...state.tenant, id: OTHER_TENANT }),
    ];
    const [tenant, entry] = [state.tenant, state.entry];
    for (const arrange of cases) {
      [state.tenant, state.entry] = [tenant, entry];
      arrange();
      const response = await post();
      expect([response.status, await response.json()]).toEqual([404, { error: 'not_found' }]);
    }
    expect(state.saves).toEqual([]);
  });
});

describe('what it saves', () => {
  it('puts the fields named into the draft at the version named, validates the whole, and saves it as the autosave does', async () => {
    const response = await post(body({ set: { title: 'Nýtt', stray: 'x' }, unset: ['note'] }));
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ ok: true, version: 4, gaps: [] });
    expect(state.saves).toEqual([
      { name: 'save_draft', args: { p_entry_id: ENTRY, p_expected_version: 3, p_data: { title: 'Nýtt', body: 'Texti' }, p_schema_version: 2, p_title: 'Nýtt', p_sort_at: null, p_preview_detail: null } },
    ]);
  });

  it('„Halda minni útgáfu“ goes through save_draft_over', async () => {
    await post(body({ entry: { id: ENTRY, expectedVersion: 3, over: true } }));
    expect(state.saves.map((s) => s.name)).toEqual(['save_draft_over']);
  });

  it('a draft at another version, newer or older, is a conflict, and the fields are put into nothing', async () => {
    for (const draft_version of [4, 2]) {
      state.draft = { ...state.draft, draft_version };
      expect(await (await post()).json()).toEqual({ ok: false, code: 'version_conflict' });
    }
    expect(state.saves).toEqual([]);
  });

  it('a save that lands between the read and the write is a conflict too: the database decides', async () => {
    state.answer = { data: null, error: { code: 'P0001', message: 'version_conflict' } };
    expect(await (await post()).json()).toEqual({ ok: false, code: 'version_conflict' });
    expect(state.saves[0]!.args.p_expected_version).toBe(3);
  });

  it('a form of another version of the type is outdated, older or newer', async () => {
    for (const schemaVersion of [1, 3]) expect(await (await post(body({ schemaVersion }))).json()).toEqual({ ok: false, code: 'outdated' });
    expect(state.saves).toEqual([]);
  });

  // After code is rolled back, a draft saved by the newer code opens in the older form, which saves it.
  it.each([[1], [2], [3]])('the version the draft is stored at (%i) refuses nothing: the same save as the autosave\'s, of the same document', async (schema_version) => {
    state.draft = { ...state.draft, schema_version, data: { title: 'Upphaf', body: 'Texti', newer: 'x' } };
    expect(await (await post()).json()).toMatchObject({ ok: true, version: 4 });
    const ordinary = await saveDraft(client as never, { entry: { id: ENTRY, expectedVersion: 3 }, data: { title: 'Nýtt', body: 'Texti', newer: 'x' }, expectedUserId: USER, schemaVersion: 2 });
    expect(ordinary).toMatchObject({ ok: true, version: 4 });
    expect(state.saves).toHaveLength(2);
    expect(state.saves[0]).toEqual(state.saves[1]);
  });

  it('a value the type does not take is refused as the autosave refuses it, and nothing of it is echoed', async () => {
    const response = await post(body({ set: { title: 12345 } }));
    const answer = await response.text();
    expect(JSON.parse(answer)).toMatchObject({ ok: false, code: 'invalid' });
    expect(answer).not.toContain('12345');
    expect(state.saves).toEqual([]);
  });

  it('a name of JavaScript\'s own is only a key', async () => {
    await post(`{"user":"${USER}","schemaVersion":2,"entry":{"id":"${ENTRY}","expectedVersion":3},"set":{"__proto__":{"title":"x"},"constructor":"y"},"unset":[]}`);
    for (const { args } of state.saves) expect(args.p_data).toEqual({ title: 'Upphaf', body: 'Texti', note: 'x' });
  });
});

describe('the first save of a new entry (WR-12)', () => {
  const KEY = '00000000-0000-4000-8000-0000000000c1';
  const written = (over: Row = {}) => ({ user: USER, schemaVersion: 2, create: { type: 'sign', key: KEY }, set: { title: 'Nýtt' }, ...over });
  beforeEach(() => {
    state.answer = { data: { entry_id: ENTRY, version: 1, created: true } };
  });

  it('makes the entry in the tenant of the address, once for its key, and says which it is', async () => {
    const response = await post(written());
    expect([response.status, await response.json()]).toMatchObject([200, { ok: true, version: 1, entryId: ENTRY }]);
    expect(state.saves).toEqual([{ name: 'create_entry_with_draft', args: expect.objectContaining({ p_tenant_id: TENANT, p_type: 'sign', p_creation_key: KEY, p_data: { title: 'Nýtt' }, p_checks: [] }) }]);
  });

  it('is held to what every save is held to', async () => {
    const answers = async (sent: unknown, headers?: Record<string, string>) => {
      const response = await post(sent, headers);
      return [response.status, state.saves.length];
    };
    expect(await answers(written(), { ...OWN, 'sec-fetch-site': 'cross-site' })).toEqual([403, 0]);
    // Both an entry and a new one, a list of fields to take out, a key that is none, and anything more than the shape.
    for (const over of [{ entry: { id: ENTRY, expectedVersion: 3 } }, { unset: [] }, { create: { type: 'sign', key: 'x' } }, { create: { type: 'sign', key: KEY, id: ENTRY } }, { create: { type: 'sign', key: KEY, checks: [] } }, { slug: 'x' }]) expect(await answers(written(over))).toEqual([400, 0]);
    state.user = { id: '00000000-0000-4000-8000-0000000000b9' };
    expect(await answers(written())).toEqual([401, 0]);
    state.user = { id: USER };
    state.tenant = { id: TENANT, slug: 'acme', name: 'Acme', status: 'suspended' };
    expect(await answers(written())).toEqual([404, 0]);
    state.tenant = null;
    expect(await answers(written())).toEqual([404, 0]);
  });

  it('a form of another version is outdated and nothing is made, by the rule of the ordinary first save', async () => {
    for (const schemaVersion of [1, 2, 3]) {
      const ordinary = await createDraftIn(client as never, TENANT, TYPE, { key: KEY, data: { title: 'Nýtt' }, schemaVersion });
      expect(await (await post(written({ schemaVersion }))).json()).toEqual(ordinary);
      expect(ordinary.ok, String(schemaVersion)).toBe(schemaVersion === 2);
    }
    expect(state.saves).toHaveLength(2);
    expect(state.saves[0]).toEqual(state.saves[1]);
  });
});
