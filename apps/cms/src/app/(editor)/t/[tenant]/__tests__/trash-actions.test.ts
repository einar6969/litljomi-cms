// H2 (docs-1.0:docs/plans/2026-12-03-trash.md sections 2, 3 and 7): the trash's server actions with a fake
// editor client. Every argument is checked before anything is read; the tenant comes only from
// api.my_tenants and the items only from what RLS shows; the database's answers are mapped to the
// editor's outcomes. The purge itself is privileged code (privileged/trash), mocked here; its own
// checks are in privileged/trash/__tests__/purge.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data?: unknown; error?: { code?: string; message?: string } | null; status?: number };

const state = vi.hoisted(() => ({
  user: null as { id: string } | null,
  tables: {} as Record<string, Answer>,
  rpc: {} as Record<string, Answer>,
  calls: [] as { name: string; args: unknown }[],
  queries: [] as { table: string; filters: [string, unknown][] }[],
  purge: vi.fn(),
  after: [] as (() => unknown)[],
  trigger: vi.fn(async (_id: string) => {}),
}));

const fake = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const query = { table, filters: [] as [string, unknown][] };
    state.queries.push(query);
    const answer = async () => ({ data: null, error: null, status: 200, ...state.tables[table] });
    const chain = {
      select: () => chain,
      eq: (column: string, value: unknown) => (query.filters.push([column, value]), chain),
      in: (column: string, value: unknown) => (query.filters.push([column, value]), chain),
      maybeSingle: answer,
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => answer().then(resolve, reject),
    };
    return chain;
  },
  async rpc(name: string, args: unknown) {
    state.calls.push({ name, args });
    return { data: null, error: null, status: 200, ...state.rpc[name] };
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => fake) }));
vi.mock('@/privileged/trash/purge-route', () => ({ purgeTrashedAsEditor: state.purge }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => void state.after.push(fn) }));
vi.mock('@/lib/worker-trigger', () => ({ triggerWorker: state.trigger }));

const { trashEntryAction, restoreEntryAction, purgeEntryAction, trashAssetsAction, restoreAssetsAction, purgeAssetsAction } = await import('../trash-actions');

const USER = '00000000-0000-4000-8000-0000000000b1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const OTHER = '00000000-0000-4000-8000-0000000000e2';
const REQUEST = '00000000-0000-4000-8000-0000000000c1';
const FILE_A = '00000000-0000-4000-8000-0000000000a1';
const FILE_B = '00000000-0000-4000-8000-0000000000a2';
const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
// Module and type names come from the registry, not from this test (no slug literals in core).
const registry = await import('@/modules/registry');
const { isSingleton } = await import('@litljomi/cms-schema');
const module_ = registry.modules.find((m) => m.types.some((t) => !isSingleton(m, t.name)))!;
const SLUG = module_.tenant;
const TYPE = module_.types.find((t) => !isSingleton(module_, t.name))!;
const singletonModule = registry.modules.find((m) => m.types.some((t) => isSingleton(m, t.name)))!;
const SINGLETON = singletonModule.types.find((t) => isSingleton(singletonModule, t.name))!;
const LIST = `/t/${encodeURIComponent(SLUG)}/${encodeURIComponent(TYPE.name)}`;
const entryPath = (id: string) => `${LIST}/${id}`;

const uses = [
  { entry_id: OTHER, type: TYPE.name, title: 'Frétt', where: 'published' },
  { entry_id: ENTRY, type: 'unknown-type', title: null, where: 'draft' },
];
const mappedUses = [
  { entryId: OTHER, href: entryPath(OTHER), title: 'Frétt', typeLabel: TYPE.label, where: 'published' },
  { entryId: ENTRY, href: `/t/${encodeURIComponent(SLUG)}/unknown-type/${ENTRY}`, title: null, typeLabel: 'unknown-type', where: 'draft' },
];

beforeEach(() => {
  state.user = { id: USER };
  state.calls = [];
  state.queries = [];
  state.purge.mockReset();
  state.after = [];
  state.trigger.mockClear();
  state.tables = {
    my_tenants: { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'active' } },
    entry_list: { data: { id: ENTRY, tenant_id: TENANT_ID, type: TYPE.name, slug: null } },
    asset_list: { data: [{ id: FILE_A }, { id: FILE_B }] },
  };
  state.rpc = {
    trash_entry: { data: { result: 'trashed', withdrawing: false } },
    restore_entry: { data: null },
    trash_assets: { data: [] },
    restore_assets: { data: [] },
  };
});

describe('trashEntryAction', () => {
  it('moves the entry to the trash through api.trash_entry and answers with its list', async () => {
    await expect(trashEntryAction(ENTRY)).resolves.toEqual({ ok: true, listPath: LIST });
    expect(state.calls).toEqual([{ name: 'trash_entry', args: { p_entry_id: ENTRY } }]);
  });

  it('a published entry too: the database requests its withdrawal, and the worker is triggered for it after the response', async () => {
    state.rpc.trash_entry = { data: { result: 'trashed', withdrawing: true } };
    state.tables.publication_status = { data: { request_id: REQUEST, status: 'pending', latest_request_id: REQUEST, latest_action: 'unpublish' } };
    await expect(trashEntryAction(ENTRY)).resolves.toEqual({ ok: true, listPath: LIST });
    expect(state.queries.find((q) => q.table === 'publication_status')?.filters).toEqual([['entry_id', ENTRY]]);
    expect(state.trigger).not.toHaveBeenCalled();
    for (const fn of state.after) await fn();
    expect(state.trigger).toHaveBeenCalledExactlyOnceWith(REQUEST);
  });

  it('triggers nothing when nothing is withdrawn, or the withdrawal is already on its way', async () => {
    await trashEntryAction(ENTRY);
    expect(state.queries.some((q) => q.table === 'publication_status')).toBe(false);
    state.rpc.trash_entry = { data: { result: 'trashed', withdrawing: true } };
    state.tables.publication_status = { data: { request_id: REQUEST, status: 'validating', latest_request_id: REQUEST, latest_action: 'unpublish' } };
    await trashEntryAction(ENTRY);
    expect(state.after).toEqual([]);
  });

  it('a failed trigger is logged, never thrown', async () => {
    state.rpc.trash_entry = { data: { result: 'trashed', withdrawing: true } };
    state.tables.publication_status = { data: { request_id: REQUEST, status: 'pending', latest_request_id: REQUEST, latest_action: 'unpublish' } };
    state.trigger.mockRejectedValueOnce(new Error('HTTP 500'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(trashEntryAction(ENTRY)).resolves.toEqual({ ok: true, listPath: LIST });
    for (const fn of state.after) await fn();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it('refuses an invalid id, no session, an entry it cannot see and a singleton, without calling the database', async () => {
    await expect(trashEntryAction('nope')).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(trashEntryAction(42 as unknown as string)).resolves.toEqual({ ok: false, code: 'invalid' });
    state.user = null;
    await expect(trashEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'auth' });
    state.user = { id: USER };
    state.tables.entry_list = { data: null };
    await expect(trashEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: singletonModule.tenant, name: 'T', status: 'active' } };
    state.tables.entry_list = { data: { id: ENTRY, tenant_id: TENANT_ID, type: SINGLETON.name, slug: null } };
    await expect(trashEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
  });

  it('answers auth for an expired session and error for every refusal', async () => {
    state.rpc.trash_entry = { error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 };
    await expect(trashEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'auth' });
    for (const message of ['not_found', 'tenant_inactive', 'forbidden']) {
      state.rpc.trash_entry = { error: { code: 'P0001', message }, status: 400 };
      await expect(trashEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    }
  });
});

describe('restoreEntryAction', () => {
  it('gives an entry that lost its address the one of its title, only where the type lets one be chosen (decision 122.6)', async () => {
    const { choosesAddress } = await import('@litljomi/cms-schema');
    const all = registry.modules.flatMap((m) => m.types.filter((type) => m.site[type.name]?.path).map((type) => ({ m, type })));
    for (const chooses of [true, false]) {
      const { m, type } = all.find(({ m, type }) => choosesAddress(m, type.name) === chooses)!;
      state.calls = [];
      state.tables = { entry_list: { data: { id: ENTRY, tenant_id: TENANT_ID, type: type.name, slug: null, title: 'Höfnin' } }, my_tenants: { data: { id: TENANT_ID, slug: m.tenant, status: 'active' } } };
      expect(await restoreEntryAction(ENTRY)).toMatchObject({ ok: true });
      expect(state.calls.slice(1)).toEqual(chooses ? [{ name: 'set_slug', args: { p_entry_id: ENTRY, p_slug: 'hofnin' } }] : []);
    }
  });

  it('restores through api.restore_entry and answers with the entry\'s page', async () => {
    await expect(restoreEntryAction(ENTRY)).resolves.toEqual({ ok: true, href: entryPath(ENTRY) });
    expect(state.calls).toEqual([{ name: 'restore_entry', args: { p_entry_id: ENTRY } }]);
    expect(state.after).toEqual([]);
  });

  it('triggers the worker for a withdrawal the restore requested', async () => {
    state.tables.publication_status = { data: { request_id: OTHER, status: 'committed', latest_request_id: REQUEST, latest_action: 'unpublish' } };
    await expect(restoreEntryAction(ENTRY)).resolves.toEqual({ ok: true, href: entryPath(ENTRY) });
    for (const fn of state.after) await fn();
    expect(state.trigger).toHaveBeenCalledExactlyOnceWith(REQUEST);
  });

  it('says why the database refused it', async () => {
    state.rpc.restore_entry = { error: { code: 'P0001', message: 'slug_taken' }, status: 400 };
    await expect(restoreEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'slug_taken' });
    state.rpc.restore_entry = { error: { code: 'P0001', message: 'singleton_taken' }, status: 400 };
    await expect(restoreEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'singleton_taken' });
    state.rpc.restore_entry = { error: { code: 'P0001', message: 'tenant_inactive' }, status: 400 };
    await expect(restoreEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.restore_entry = { error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 };
    await expect(restoreEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'auth' });
  });

  it('refuses an invalid id, no session and an entry it cannot see, without calling the database', async () => {
    await expect(restoreEntryAction('x')).resolves.toEqual({ ok: false, code: 'invalid' });
    state.user = null;
    await expect(restoreEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'auth' });
    state.user = { id: USER };
    state.tables.entry_list = { data: null };
    await expect(restoreEntryAction(ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.calls).toEqual([]);
  });
});

describe('purgeEntryAction', () => {
  it('purges through the privileged code, in the tenant my_tenants resolved, and names where the entry is used', async () => {
    state.purge.mockResolvedValueOnce({ ok: true, outcomes: [{ id: ENTRY, result: 'in_use', uses }] });
    await expect(purgeEntryAction(SLUG, ENTRY)).resolves.toEqual({ ok: true, result: 'in_use', uses: mappedUses });
    expect(state.purge).toHaveBeenCalledExactlyOnceWith('entry', TENANT_ID, [ENTRY]);
    expect(state.queries[0]).toEqual({ table: 'my_tenants', filters: [['slug', SLUG]] });
    state.purge.mockResolvedValueOnce({ ok: true, outcomes: [{ id: ENTRY, result: 'deleted', uses: [] }] });
    await expect(purgeEntryAction(SLUG, ENTRY)).resolves.toEqual({ ok: true, result: 'deleted', uses: [] });
  });

  it('names a single page that uses it by its label', async () => {
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: singletonModule.tenant, name: 'T', status: 'active' } };
    state.purge.mockResolvedValueOnce({ ok: true, outcomes: [{ id: ENTRY, result: 'in_use', uses: [{ entry_id: OTHER, type: SINGLETON.name, title: 'a@b.example', where: 'draft' }] }] });
    await expect(purgeEntryAction(singletonModule.tenant, ENTRY)).resolves.toMatchObject({ uses: [{ title: SINGLETON.label, typeLabel: null }] });
  });

  it('refuses bad arguments, no session, an unknown or suspended tenant, without the privileged code', async () => {
    await expect(purgeEntryAction(SLUG, 'x')).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(purgeEntryAction(null as unknown as string, ENTRY)).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(purgeEntryAction('x'.repeat(500), ENTRY)).resolves.toEqual({ ok: false, code: 'invalid' });
    state.user = null;
    await expect(purgeEntryAction(SLUG, ENTRY)).resolves.toEqual({ ok: false, code: 'auth' });
    state.user = { id: USER };
    state.tables.my_tenants = { data: null };
    await expect(purgeEntryAction(SLUG, ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    state.tables.my_tenants = { data: { id: TENANT_ID, slug: SLUG, name: 'T', status: 'suspended' } };
    await expect(purgeEntryAction(SLUG, ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.purge).not.toHaveBeenCalled();
  });

  it('passes auth through and answers error when the privileged code throws', async () => {
    state.purge.mockResolvedValueOnce({ ok: false, code: 'auth' });
    await expect(purgeEntryAction(SLUG, ENTRY)).resolves.toEqual({ ok: false, code: 'auth' });
    state.purge.mockRejectedValueOnce(new Error('purge_entry: 42501'));
    await expect(purgeEntryAction(SLUG, ENTRY)).resolves.toEqual({ ok: false, code: 'error' });
  });
});

describe('trashAssetsAction', () => {
  it('trashes only the files of the resolved tenant RLS shows, in one call, and names where a file is used', async () => {
    state.tables.asset_list = { data: [{ id: FILE_A }] };
    state.rpc.trash_assets = { data: [{ asset_id: FILE_A, result: 'in_use', uses }] };
    await expect(trashAssetsAction(SLUG, [FILE_A, FILE_B, FILE_A])).resolves.toEqual({
      ok: true,
      results: [
        { id: FILE_A, result: 'in_use', uses: mappedUses },
        { id: FILE_B, result: 'not_found', uses: [] },
      ],
    });
    expect(state.queries.find((q) => q.table === 'asset_list')?.filters).toEqual([
      ['tenant_id', TENANT_ID],
      ['id', [FILE_A, FILE_B]],
    ]);
    expect(state.calls).toEqual([{ name: 'trash_assets', args: { p_asset_ids: [FILE_A] } }]);
  });

  it('calls nothing when no file is the tenant\'s', async () => {
    state.tables.asset_list = { data: [] };
    await expect(trashAssetsAction(SLUG, [FILE_A])).resolves.toEqual({ ok: true, results: [{ id: FILE_A, result: 'not_found', uses: [] }] });
    expect(state.calls).toEqual([]);
  });

  it('refuses bad arguments: not an array, empty, more than 200, a malformed id', async () => {
    const many = Array.from({ length: 201 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    for (const ids of [FILE_A, [], many, ['x'], null]) {
      await expect(trashAssetsAction(SLUG, ids as unknown as string[])).resolves.toEqual({ ok: false, code: 'invalid' });
    }
    expect(state.calls).toEqual([]);
  });

  it('answers auth and error for a failed call, and error for an answer it does not know', async () => {
    state.rpc.trash_assets = { error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 };
    await expect(trashAssetsAction(SLUG, [FILE_A])).resolves.toEqual({ ok: false, code: 'auth' });
    state.rpc.trash_assets = { error: { code: '22023', message: 'too many' }, status: 400 };
    await expect(trashAssetsAction(SLUG, [FILE_A])).resolves.toEqual({ ok: false, code: 'error' });
    state.rpc.trash_assets = { data: [{ asset_id: FILE_A, result: 'eaten', uses: null }] };
    await expect(trashAssetsAction(SLUG, [FILE_A])).resolves.toEqual({ ok: false, code: 'error' });
  });
});

describe('restoreAssetsAction', () => {
  it('restores the tenant\'s files through api.restore_assets', async () => {
    state.rpc.restore_assets = { data: [{ asset_id: FILE_A, result: 'restored' }, { asset_id: FILE_B, result: 'not_trashed' }] };
    await expect(restoreAssetsAction(SLUG, [FILE_A, FILE_B])).resolves.toEqual({
      ok: true,
      results: [
        { id: FILE_A, result: 'restored' },
        { id: FILE_B, result: 'not_trashed' },
      ],
    });
    expect(state.calls).toEqual([{ name: 'restore_assets', args: { p_asset_ids: [FILE_A, FILE_B] } }]);
  });

  it('refuses a bad argument and no session', async () => {
    await expect(restoreAssetsAction(SLUG, ['x'])).resolves.toEqual({ ok: false, code: 'invalid' });
    state.user = null;
    await expect(restoreAssetsAction(SLUG, [FILE_A])).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.calls).toEqual([]);
  });
});

describe('purgeAssetsAction', () => {
  it('purges through the privileged code in the resolved tenant and maps each result', async () => {
    state.purge.mockResolvedValueOnce({
      ok: true,
      outcomes: [
        { id: FILE_A, result: 'still_public', uses: [] },
        { id: FILE_B, result: 'in_use', uses },
      ],
    });
    await expect(purgeAssetsAction(SLUG, [FILE_A, FILE_B])).resolves.toEqual({
      ok: true,
      results: [
        { id: FILE_A, result: 'still_public', uses: [] },
        { id: FILE_B, result: 'in_use', uses: mappedUses },
      ],
    });
    expect(state.purge).toHaveBeenCalledExactlyOnceWith('asset', TENANT_ID, [FILE_A, FILE_B]);
  });

  it('refuses bad arguments without the privileged code', async () => {
    await expect(purgeAssetsAction(SLUG, ['x'])).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(purgeAssetsAction(SLUG, [])).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(purgeAssetsAction('BAD SLUG', [FILE_A])).resolves.toEqual({ ok: false, code: 'error' });
    expect(state.purge).not.toHaveBeenCalled();
  });
});
