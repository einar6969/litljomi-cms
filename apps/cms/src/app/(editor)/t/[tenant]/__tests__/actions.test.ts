import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null; status?: number };

const USER = '00000000-0000-4000-8000-0000000000b1';
const OTHER_USER = '00000000-0000-4000-8000-0000000000b2';

const state = vi.hoisted(() => ({
  user: null as { id: string } | null,
  tables: {} as Record<string, Answer>,
  rpc: {} as Record<string, Answer>,
  calls: [] as { name: string; args: unknown }[],
  reads: [] as { name: string; args: unknown }[],
  queries: [] as { table: string; filters: [string, unknown][] }[],
}));

const fake = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const query = { table, filters: [] as [string, unknown][] };
    state.queries.push(query);
    const chain = {
      select: () => chain,
      eq: (column: string, value: unknown) => (query.filters.push([column, value]), chain),
      maybeSingle: async () => ({ data: null, error: null, ...state.tables[table] }),
    };
    return chain;
  },
  async rpc(name: string, args: unknown) {
    (name.endsWith('_by_id') ? state.reads : state.calls).push({ name, args });
    return { data: null, error: null, status: 200, ...state.rpc[name] };
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));

const { confirmCopiedAction, copyEntryAction, createDraftAction, loadDraftAction, openSingletonAction, saveDraftAction: saveDraftAs } = await import('../actions');
/** A save by the signed-in editor the form was opened for (M2-17: every save names its user). */
const saveDraftAction = (id: string, expectedVersion: number, data: unknown) => saveDraftAs(id, expectedVersion, data, USER);

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
// Module and type names come from the registry, not from this test (no slug literals in core).
const registry = await import('@/modules/registry');
const module_ = registry.modules[0]!;
const SLUG = module_.tenant;
const TYPE = module_.types[0]!;
// A module that declares a singleton type (M2-09), found through the registry.
const { isSingleton } = await import('@litljomi/cms-schema');
const singletonModule = registry.modules.find((m) => m.types.some((t) => isSingleton(m, t.name)))!;
const SINGLETON = singletonModule.types.find((t) => isSingleton(singletonModule, t.name))!;
const ORDINARY = singletonModule.types.find((t) => !isSingleton(singletonModule, t.name))!;

beforeEach(() => {
  state.user = { id: USER };
  state.calls = [];
  state.reads = [];
  state.queries = [];
  state.tables = {
    my_tenants: { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'active' } },
    entry_list: { data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name } },
  };
  state.rpc = { save_draft: { data: 4 }, set_slug: {} };
});

describe('createDraftAction (WR-12)', () => {
  const KEY = '00000000-0000-4000-8000-0000000000c1';
  const DATA = { [TYPE.preview.title]: 'Nýtt' };
  const create = (over: { slug?: unknown; type?: unknown; key?: unknown; data?: unknown; user?: unknown; version?: unknown } = {}) =>
    createDraftAction(...([SLUG, TYPE.name, KEY, DATA, USER, TYPE.version].map((value, i) => { const key = (['slug', 'type', 'key', 'data', 'user', 'version'] as const)[i]!; return key in over ? over[key] : value; }) as Parameters<typeof createDraftAction>));
  beforeEach(() => {
    state.rpc.create_entry_with_draft = { data: { entry_id: ENTRY, version: 1, created: true } };
  });

  it('makes the entry with what was written, in the tenant named only through my_tenants, at the type\'s version, and gives it its slug', async () => {
    await expect(create()).resolves.toMatchObject({ ok: true, version: 1, entryId: ENTRY });
    expect(state.queries[0]).toEqual({ table: 'my_tenants', filters: [['slug', SLUG]] });
    expect(state.calls).toEqual([
      { name: 'create_entry_with_draft', args: expect.objectContaining({ p_tenant_id: TENANT_ID, p_type: TYPE.name, p_creation_key: KEY, p_data: DATA, p_schema_version: TYPE.version, p_title: 'Nýtt', p_checks: [] }) },
      { name: 'set_slug', args: { p_entry_id: ENTRY, p_slug: 'nytt' } },
    ]);
  });

  // A first try held up on the way arrives after the second: whatever it carries is older, and must not be saved.
  it('a key that has made its entry already writes nothing, and says which entry it is', async () => {
    state.rpc.create_entry_with_draft = { data: { entry_id: ENTRY, version: 1, created: false } };
    await expect(create()).resolves.toEqual({ ok: false, code: 'made', entryId: ENTRY });
    expect(state.calls.map((call) => call.name)).toEqual(['create_entry_with_draft']);
  });

  it('refuses, without calling the database: another type, a single page, another tenant, a suspended one, an older form, another user', async () => {
    await expect(create({ type: 'nonexistent' })).resolves.toEqual({ ok: false, code: 'error' });
    await expect(create({ version: TYPE.version + 1 })).resolves.toEqual({ ok: false, code: 'outdated' });
    await expect(create({ user: OTHER_USER })).resolves.toEqual({ ok: false, code: 'auth' });
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: singletonModule.tenant, name: 'T', status: 'active' } };
    await expect(create({ slug: singletonModule.tenant, type: SINGLETON.name, version: SINGLETON.version })).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } };
    await expect(create()).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.my_tenants = { data: null };
    await expect(create()).resolves.toEqual({ ok: false, code: 'error' });
    state.user = null;
    await expect(create()).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.calls).toEqual([]);
  });

  it('refuses arguments of another shape before anything is asked', async () => {
    for (const over of [{ slug: {} }, { type: 7 }, { type: 'x'.repeat(500) }, { key: 'x' }, { key: undefined }, { user: 'x' }, { version: 0 }]) await expect(create(over)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.queries).toEqual([]);
  });

  it('a refusal by the database, or an answer that is none, is an error and nothing is claimed', async () => {
    state.rpc.create_entry_with_draft = { data: null, error: { code: 'P0001', message: 'not_found' } };
    await expect(create()).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.create_entry_with_draft = { data: 'x' };
    await expect(create()).resolves.toEqual({ ok: false, code: 'error' });
  });
});

describe('copyEntryAction and confirmCopiedAction (WR-10)', () => {
  const COPY = '00000000-0000-4000-8000-0000000000e2';
  const KEY = '00000000-0000-4000-8000-0000000000c2';
  const DATA = { [TYPE.preview.title]: 'Frumrit' };
  // A published entry: its slug, its place, its versions and its dates are all there to be carried over by mistake.
  const source = (over: Record<string, unknown> = {}) => ({
    data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name, slug: 'frumrit', data: DATA, schema_version: TYPE.version, draft_version: 9, published_draft_version: 9, first_published_at: '2026-06-01', order_position: 3, status: 'published', ...over },
  });
  beforeEach(() => {
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name, slug: 'frumrit' } };
    state.rpc.entry_detail_by_id = source();
    state.rpc.create_entry_with_draft = { data: { entry_id: COPY, version: 1, created: true } };
  });

  it('makes an entry of the saved draft and nothing else of the source, with what to look over, and leads to it', async () => {
    await expect(copyEntryAction(ENTRY, KEY)).resolves.toEqual({ ok: true, href: `/t/${SLUG}/${TYPE.name}/${COPY}` });
    const [made, slug, ...rest] = state.calls;
    expect(made).toEqual({
      name: 'create_entry_with_draft',
      args: { p_tenant_id: TENANT_ID, p_type: TYPE.name, p_creation_key: KEY, p_data: DATA, p_schema_version: TYPE.version, p_title: 'Frumrit', p_sort_at: null, p_preview_detail: null, p_checks: [{ place: TYPE.preview.title, value_hash: expect.stringMatching(/^[0-9a-f]{64}$/) }] },
    });
    // Its own slug, from its title, on the copy; the source is only read.
    expect(slug).toEqual({ name: 'set_slug', args: { p_entry_id: COPY, p_slug: 'frumrit' } });
    expect(rest).toEqual([]);
  });

  it('the same key again leads to the copy made before, and saves nothing over it', async () => {
    state.rpc.create_entry_with_draft = { data: { entry_id: COPY, version: 1, created: false } };
    await expect(copyEntryAction(ENTRY, KEY)).resolves.toMatchObject({ ok: true });
    expect(state.calls.map((call) => call.name)).toEqual(['create_entry_with_draft']);
  });

  it('refuses an entry in the trash, one that is not there, a single page, and a draft it cannot bring up to date', async () => {
    state.rpc.entry_detail_by_id = source({ status: 'archived' });
    await expect(copyEntryAction(ENTRY, KEY)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.entry_detail_by_id = source({ schema_version: TYPE.version + 1 });
    await expect(copyEntryAction(ENTRY, KEY)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.entry_detail_by_id = { data: null };
    await expect(copyEntryAction(ENTRY, KEY)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.entry_list = { data: null };
    await expect(copyEntryAction(ENTRY, KEY)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables = { my_tenants: { data: { id: TENANT_ID, slug: singletonModule.tenant, name: 'T', status: 'active' } }, entry_list: { data: { id: ENTRY, tenant_id: TENANT_ID, type: SINGLETON.name } } };
    await expect(copyEntryAction(ENTRY, KEY)).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
  });

  it('refuses arguments of another shape, and a caller without a session, before anything is read', async () => {
    for (const [id, key] of [['x', KEY], [ENTRY, 'x'], [ENTRY, undefined]] as const) await expect(copyEntryAction(id, key as string)).resolves.toEqual({ ok: false, code: 'error' });
    state.user = null;
    await expect(copyEntryAction(ENTRY, KEY)).resolves.toEqual({ ok: false, code: 'auth' });
    expect([state.queries, state.calls, state.reads]).toEqual([[], [], []]);
  });

  it('settles the places named of the entry named, and says so only when it is done', async () => {
    state.rpc.confirm_copied = { data: 1 };
    await expect(confirmCopiedAction(ENTRY, ['title', 'list/#a/value'])).resolves.toEqual({ ok: true });
    expect(state.calls).toEqual([{ name: 'confirm_copied', args: { p_entry_id: ENTRY, p_places: ['title', 'list/#a/value'] } }]);
    state.rpc.confirm_copied = { error: { code: '42501' } };
    await expect(confirmCopiedAction(ENTRY, ['title'])).resolves.toEqual({ ok: false });
    state.calls = [];
    // Never all of them by leaving the places out.
    for (const places of [undefined, null, [], [''], ['x'.repeat(1001)], Array(201).fill('x')]) await expect(confirmCopiedAction(ENTRY, places as string[])).resolves.toEqual({ ok: false });
    expect(state.calls).toEqual([]);
  });

  it('settles nothing in a tenant that is suspended or not the editor\'s, nor of an entry they cannot see: the database is not asked to', async () => {
    state.rpc.confirm_copied = { data: 1 };
    const { my_tenants, entry_list } = state.tables;
    for (const tables of [{ my_tenants: { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } }, entry_list }, { my_tenants: { data: null }, entry_list }, { my_tenants, entry_list: { data: null } }, { my_tenants: { error: { code: '08006' } }, entry_list }]) {
      state.tables = tables as typeof state.tables;
      await expect(confirmCopiedAction(ENTRY, ['title'])).resolves.toEqual({ ok: false });
    }
    expect(state.calls).toEqual([]);
  });
});

describe('openSingletonAction (M2-09)', () => {
  beforeEach(() => {
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: singletonModule.tenant, name: 'T', status: 'active' } };
    state.rpc.create_singleton_entry = { data: ENTRY };
  });

  it('opens the singleton type in the tenant named only through my_tenants, at the type\'s version', async () => {
    await expect(openSingletonAction(singletonModule.tenant, SINGLETON.name)).resolves.toEqual({ ok: true, entryId: ENTRY });
    expect(state.queries[0]).toEqual({ table: 'my_tenants', filters: [['slug', singletonModule.tenant]] });
    expect(state.calls).toEqual([
      { name: 'create_singleton_entry', args: { p_tenant_id: TENANT_ID, p_type: SINGLETON.name, p_schema_version: SINGLETON.version } },
    ]);
  });

  it('refuses a type that is not a singleton, not in the module, or an invalid argument, without calling the database', async () => {
    await expect(openSingletonAction(singletonModule.tenant, ORDINARY.name)).resolves.toEqual({ ok: false, code: 'error' });
    await expect(openSingletonAction(singletonModule.tenant, 'nonexistent')).resolves.toEqual({ ok: false, code: 'error' });
    await expect(openSingletonAction(singletonModule.tenant, 'x'.repeat(500))).resolves.toEqual({ ok: false, code: 'error' });
    await expect(openSingletonAction({} as unknown as string, SINGLETON.name)).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
  });

  it('refuses a tenant the editor is not a member of, and a suspended one', async () => {
    state.tables.my_tenants = { data: null };
    await expect(openSingletonAction(singletonModule.tenant, SINGLETON.name)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: singletonModule.tenant, name: 'T', status: 'suspended' } };
    await expect(openSingletonAction(singletonModule.tenant, SINGLETON.name)).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
  });

  it('maps no session and an expired JWT to auth, and every database error to the generic error', async () => {
    state.user = null;
    await expect(openSingletonAction(singletonModule.tenant, SINGLETON.name)).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.calls).toEqual([]);
    state.user = { id: USER };
    state.rpc.create_singleton_entry = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await expect(openSingletonAction(singletonModule.tenant, SINGLETON.name)).resolves.toEqual({ ok: false, code: 'auth' });
    for (const error of [{ code: 'P0001', message: 'singleton_mismatch' }, { code: 'P0001', message: 'not_found' }, { code: '23505', message: 'dup' }]) {
      state.rpc.create_singleton_entry = { error };
      await expect(openSingletonAction(singletonModule.tenant, SINGLETON.name)).resolves.toEqual({ ok: false, code: 'error' });
    }
    state.rpc.create_singleton_entry = { data: null };
    await expect(openSingletonAction(singletonModule.tenant, SINGLETON.name)).resolves.toEqual({ ok: false, code: 'error' });
  });
});

describe('saveDraftAction', () => {
  const title = Object.entries(TYPE.fields).find(([, f]) => (f as { kind: string }).kind === 'text')![0];

  it('validates, strips unknown keys, computes the query columns and saves at the type\'s version', async () => {
    const data = { [title]: 'Brauð ársins 2025', notAField: 'x', __proto__x: 1 };
    const { gapsOf } = await import('@/editor/publish/gaps');
    // The answer also carries what the publish validator has against the document that was saved (WR-05).
    await expect(saveDraftAction(ENTRY, 3, data)).resolves.toEqual({ ok: true, version: 4, gaps: gapsOf(TYPE, { [title]: 'Brauð ársins 2025' }) });
    const [call] = state.calls;
    expect(call!.name).toBe('save_draft');
    const args = call!.args as Record<string, unknown>;
    expect(args).toMatchObject({ p_entry_id: ENTRY, p_expected_version: 3, p_schema_version: TYPE.version });
    expect(args.p_data).toEqual({ [title]: 'Brauð ársins 2025' });
    expect(args.p_title).toBe(TYPE.queryColumns({ [title]: 'Brauð ársins 2025' }).title);
  });

  it('WR-16: „Halda minni útgáfu“ is the same save through save_draft_over; anything but a plain yes or no is invalid', async () => {
    state.rpc.save_draft_over = { data: 4 };
    await expect(saveDraftAs(ENTRY, 3, { [title]: 'Mitt' }, USER, { over: true })).resolves.toMatchObject({ ok: true, version: 4 });
    expect(state.calls.map((c) => c.name)).toContain('save_draft_over');
    expect(state.calls.map((c) => c.name)).not.toContain('save_draft');
    expect(state.calls[0]!.args).toMatchObject({ p_entry_id: ENTRY, p_expected_version: 3, p_data: { [title]: 'Mitt' }, p_schema_version: TYPE.version });
    state.calls.length = 0;
    await expect(saveDraftAs(ENTRY, 3, {}, USER, { over: 'yes' } as never)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.calls).toEqual([]);
  });

  it('a form of another version of the type is outdated, older or newer, and saves nothing; one that names none is saved', async () => {
    for (const schemaVersion of [TYPE.version + 1, TYPE.version + 7]) {
      await expect(saveDraftAs(ENTRY, 3, { [title]: 'x' }, USER, { schemaVersion })).resolves.toEqual({ ok: false, code: 'outdated' });
    }
    expect(state.calls).toEqual([]);
    await expect(saveDraftAs(ENTRY, 3, { [title]: 'x' }, USER, { schemaVersion: TYPE.version })).resolves.toMatchObject({ ok: true });
    await expect(saveDraftAs(ENTRY, 3, { [title]: 'x' }, USER)).resolves.toMatchObject({ ok: true });
    await expect(saveDraftAs(ENTRY, 3, {}, USER, { schemaVersion: 0 })).resolves.toEqual({ ok: false, code: 'invalid' });
  });

  it('WR-05: the gaps are of the parsed draft that was saved, by code and path only, and a save that fails carries none', async () => {
    const result = await saveDraftAction(ENTRY, 3, { notAField: 'x' });
    if (!result.ok) throw new Error('expected a save');
    const required = Object.entries(TYPE.fields).filter(([, f]) => (f as { required: boolean }).required).map(([key]) => key);
    // An empty draft lacks every required field, and nothing is said of a key the type does not define.
    expect(result.gaps?.map((gap) => gap.path[0]).sort()).toEqual([...required].sort());
    expect(result.gaps?.every((gap) => Object.keys(gap).sort().join() === 'code,path')).toBe(true);
    state.rpc.save_draft = { error: { code: 'P0001', message: 'version_conflict' } };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'version_conflict' });
  });

  it('answers invalid, with paths and messages but no values, and does not call save_draft', async () => {
    const result = await saveDraftAction(ENTRY, 3, { [title]: 12345 });
    expect(result).toMatchObject({ ok: false, code: 'invalid' });
    expect(JSON.stringify(result)).not.toContain('12345');
    await expect(saveDraftAction(ENTRY, 3, null)).resolves.toMatchObject({ code: 'invalid' });
    await expect(saveDraftAction(ENTRY, 3, [1])).resolves.toMatchObject({ code: 'invalid' });
    expect(state.calls).toEqual([]);
  });

  it('rejects a malformed entry id or version before any database call', async () => {
    for (const [id, v] of [['not-a-uuid', 3], [ENTRY, 0], [ENTRY, 1.5], [ENTRY, 2 ** 31], [ENTRY, '3'], [{}, 3]] as const) {
      await expect(saveDraftAction(id as string, v as number, {})).resolves.toMatchObject({ ok: false, code: 'invalid' });
    }
    expect(state.queries).toEqual([]);
  });

  it('M2-17: a session of another user than the one named is auth, before any database call', async () => {
    state.user = { id: OTHER_USER };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.queries).toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it('M2-17: a missing or malformed user is invalid, before any database call', async () => {
    for (const user of [undefined, '', 'u1', 'not-a-uuid-at-all', 42, null]) {
      await expect(saveDraftAs(ENTRY, 3, {}, user as string)).resolves.toEqual({ ok: false, code: 'invalid' });
    }
    expect(state.queries).toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it('maps version_conflict', async () => {
    state.rpc.save_draft = { error: { code: 'P0001', message: 'version_conflict' } };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'version_conflict' });
  });

  it('review focus 1: no session, an expired JWT and a 401 are auth', async () => {
    state.user = null;
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.calls).toEqual([]);
    state.user = { id: USER };
    state.rpc.save_draft = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'auth' });
    state.rpc.save_draft = { error: { code: '42501', message: 'permission denied' }, status: 401 };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'auth' });
  });

  it('maps integrity SQLSTATEs, not_found and a thrown error to the generic error, never echoing the message', async () => {
    for (const error of [
      { code: '23514', message: 'new row violates check constraint "drafts_data_object"' },
      { code: '23503', message: 'fk' },
      { code: '22P02', message: 'bad ref' },
      { code: '54000', message: 'too many references' },
      { code: 'P0001', message: 'not_found' },
      { code: 'P0001', message: 'forbidden' },
    ]) {
      state.rpc.save_draft = { error };
      const result = await saveDraftAction(ENTRY, 3, {});
      expect(result).toEqual({ ok: false, code: 'error' });
    }
    state.rpc.save_draft = {};
    state.tables.entry_list = { error: { code: 'XX000' } };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'error' });
  });

  it('rejects an entry that is not visible, in a suspended tenant, or of a type outside the module', async () => {
    state.tables.entry_list = { data: null };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: 'nonexistent' } };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name } };
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } };
    await expect(saveDraftAction(ENTRY, 3, {})).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
  });

  it('keeps an unedited image value unchanged', async () => {
    const image = Object.entries(TYPE.fields).find(([, f]) => (f as { kind: string }).kind === 'image')![0];
    const value = { _ref: '00000000-0000-4000-8000-0000000000a1', _kind: 'asset', alt: 'Brauð' };
    await saveDraftAction(ENTRY, 3, { [image]: value });
    expect((state.calls[0]!.args as { p_data: Record<string, unknown> }).p_data[image]).toEqual(value);
  });
});

describe('loadDraftAction (M2-11: the newer version after a conflict)', () => {
  it('reads the draft and its version by id, and only in the tenant loadEntryContext found', async () => {
    state.rpc.entry_detail_by_id = { data: { tenant_id: TENANT_ID, data: { title: 'Þeirra' }, draft_version: 7 } };
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: true, version: 7, data: { title: 'Þeirra' } });
    expect(state.queries.map((q) => q.table)).toEqual(['entry_list', 'my_tenants']);
    expect(state.reads).toEqual([{ name: 'entry_detail_by_id', args: { p_entry_id: ENTRY } }]);
    expect(state.calls).toEqual([]);
    state.rpc.entry_detail_by_id = { data: { tenant_id: 'another', data: { title: 'Þeirra' }, draft_version: 7 } };
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
  });

  it('reads a draft whose data is not an object as empty', async () => {
    state.rpc.entry_detail_by_id = { data: { tenant_id: TENANT_ID, data: [1], draft_version: 2 } };
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: true, version: 2, data: {} });
  });

  it('rejects a malformed id before any database call', async () => {
    for (const id of ['not-a-uuid', 5, {}]) await expect(loadDraftAction(id as string)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.queries).toEqual([]);
  });

  it('answers auth without a session, and the generic error for a hidden entry, a database error or a bad row', async () => {
    state.user = null;
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.queries).toEqual([]);
    state.user = { id: USER };
    state.rpc.entry_detail_by_id = { data: null };
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.entry_detail_by_id = { data: { tenant_id: TENANT_ID, data: {}, draft_version: 'x' } };
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.entry_detail_by_id = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: false, code: 'auth' });
    state.rpc.entry_detail_by_id = { error: { code: 'XX000', message: 'secret detail' } };
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.entry_list = { data: null };
    await expect(loadDraftAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
  });
});
