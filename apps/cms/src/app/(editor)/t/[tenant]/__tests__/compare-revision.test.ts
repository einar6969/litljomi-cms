// The comparison a restore starts from (decision 111.2): the version opened, the newest published one
// and the draft, each as a save would store it now, read with the editor's own session; and what became
// of the files and entries they name. What it shows must be what restoreRevisionAction then saves.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineType, image, list, reference, text } from '@litljomi/cms-schema';

type Row = Record<string, unknown>;
type Failure = { code: string } | null;

const TENANT = '00000000-0000-4000-8000-0000000000f1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OLD = id(101);
const NEWEST = id(102);

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
  errors: {} as Record<string, { code: string } | null>,
  revisions: {} as Record<string, Record<string, unknown>>,
  draft: null as Record<string, unknown> | null,
  saves: [] as { name: string; args: Record<string, unknown> }[],
  reads: [] as string[],
  signed: [] as string[],
  unsignable: new Set<string>(),
}));

/** A fake of the reads: a table's rows, filtered by the query's own `eq` and `in`, newest order as given. */
const client = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    state.reads.push(table);
    const filters: ((row: Row) => boolean)[] = [];
    const answer = () => ({ data: state.errors[table] ? null : (state.tables[table] ?? []).filter((row) => filters.every((f) => f(row))), error: (state.errors[table] ?? null) as Failure });
    const chain = {
      select: () => chain,
      eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), chain),
      in: (column: string, values: unknown[]) => (filters.push((row) => values.includes(row[column])), chain),
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({ ...answer(), data: answer().data?.[0] ?? null }),
      then: (resolve: (v: unknown) => unknown) => Promise.resolve(answer()).then(resolve),
    };
    return chain;
  },
  async rpc(name: string, args: Record<string, unknown>) {
    if (name === 'revision_detail_by_id') return { data: state.revisions[args.p_revision_id as string] ?? null, error: state.errors[name] ?? null };
    if (name === 'entry_detail_by_id') return { data: state.draft, error: state.errors[name] ?? null };
    state.saves.push({ name, args });
    return { data: 8, error: null };
  },
  storage: {
    from: () => ({
      info: async () => ({ data: { contentType: 'image/jpeg' }, error: null }),
      createSignedUrls: async (paths: string[]) => {
        state.signed.push(...paths);
        return { data: paths.map((path) => (state.unsignable.has(path) ? { path, signedUrl: '', error: 'no' } : { path, signedUrl: `https://signed/${path}`, error: null })), error: null };
      },
    }),
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
vi.mock('@/editor/server/thumbnail', () => ({ ensureThumbnail: vi.fn(async () => ({ ok: false, code: 'error' })) }));

const TYPE = defineType({
  name: 'work',
  version: 2,
  label: 'Work',
  fields: {
    title: text({ label: 'Title' }),
    cover: image({ label: 'Cover' }),
    images: list(image({ label: 'Image' }), { label: 'Images' }),
    related: reference({ label: 'Related', to: ['work'] }),
  },
  preview: { title: 'title' },
  orderBy: 'title',
  transforms: {
    1: (data) => {
      const { heading, broken, ...rest } = data as Row;
      if (broken) throw new Error('cannot');
      return { ...rest, title: heading };
    },
  },
});
const HOME = defineType({ name: 'home', version: 1, label: 'Forsíða', fields: { heading: text({ label: 'Heading' }) }, preview: { title: 'heading' }, orderBy: 'heading' });
vi.mock('@/modules/registry', () => ({ getType: (_slug: string, type: string) => (type === 'home' ? HOME : TYPE), getModule: () => ({ structure: [{ type: 'work', label: 'Work' }, { type: 'home', label: 'Forsíða', singleton: true }] }) }));

const { compareRevisionAction, restoreRevisionAction } = await import('../actions');

const asset = (n: number, alt = '') => ({ _ref: id(n), _kind: 'asset', alt });
const entry = (n: number) => ({ _ref: id(n), _kind: 'entry' });
const file = (n: number, over: Row = {}): Row => ({ id: id(n), tenant_id: TENANT, original_path: `o/${n}`, thumb_path: `t/${n}`, mime: 'image/jpeg', archived_at: null, ...over });
const revision = (data: Row, schema_version = 2): Row => ({ tenant_id: TENANT, entry_id: ENTRY, data, schema_version });
const compare = async () => {
  const result = await compareRevisionAction(ENTRY, OLD);
  if (!result.ok) throw new Error(result.code);
  return result;
};

beforeEach(() => {
  state.user = { id: 'u1' };
  state.errors = {};
  state.saves = [];
  state.reads = [];
  state.signed = [];
  state.unsignable = new Set();
  state.tables = {
    my_tenants: [{ id: TENANT, slug: 'acme', status: 'active' }],
    entry_list: [{ id: ENTRY, tenant_id: TENANT, type: 'work', title: 'This', archived_at: null }],
    revision_list: [{ id: NEWEST, tenant_id: TENANT, entry_id: ENTRY, is_published: true }],
    asset_list: [],
    trash_list: [],
  };
  state.revisions = { [OLD]: revision({ title: 'Old' }), [NEWEST]: revision({ title: 'New' }) };
  state.draft = { tenant_id: TENANT, data: { title: 'Draft' }, schema_version: 2, draft_version: 7 };
});

describe('compareRevisionAction', () => {
  it('answers the three versions at the current schema, with the draft and schema versions, and saves nothing', async () => {
    state.revisions[OLD] = revision({ heading: 'Old' }, 1);
    await expect(compareRevisionAction(ENTRY, OLD)).resolves.toEqual({
      ok: true,
      draftVersion: 7,
      schemaVersion: 2,
      dropsFields: false,
      version: { title: 'Old' },
      newest: { revisionId: NEWEST, published: true, data: { title: 'New' } },
      draft: { title: 'Draft' },
      files: {},
      entries: {},
    });
    expect(state.saves).toEqual([]);
  });

  it('shows exactly what the restore then saves', async () => {
    state.revisions[OLD] = revision({ heading: 'Old', stray: 1, cover: asset(1, 'A') }, 1);
    state.tables.asset_list = [file(1)];
    const shown = await compare();
    await restoreRevisionAction(ENTRY, OLD, shown.draftVersion, shown.schemaVersion);
    expect(state.saves).toEqual([{ name: 'restore_draft', args: expect.objectContaining({ p_data: shown.version, p_expected_version: 7, p_schema_version: 2 }) }]);
  });

  it('says fields are dropped only for an older schema whose value went nowhere, not for one a transform moved', async () => {
    state.revisions[OLD] = revision({ heading: 'Old', subtitle: 'Gone' }, 1);
    expect((await compare()).dropsFields).toBe(true);
    state.revisions[OLD] = revision({ heading: 'Old', subtitle: '' }, 1);
    expect((await compare()).dropsFields).toBe(false);
  });

  it('a version that cannot be brought to the current schema, or that its rules refuse, is `cannot`', async () => {
    for (const data of [revision({ broken: true }, 1), revision({}, 3), revision({ title: 12 })]) {
      state.revisions[OLD] = data;
      await expect(compareRevisionAction(ENTRY, OLD)).resolves.toEqual({ ok: false, code: 'cannot' });
    }
  });

  it('a draft or a published version that cannot be is never passed off as empty: no comparison, and not `cannot`', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.revisions[NEWEST] = revision({ title: 12 });
    await expect(compareRevisionAction(ENTRY, OLD)).resolves.toEqual({ ok: false, code: 'error' });
    state.revisions[NEWEST] = revision({ title: 'New' });
    state.draft = { ...state.draft, data: { broken: true }, schema_version: 1 };
    await expect(compareRevisionAction(ENTRY, OLD)).resolves.toEqual({ ok: false, code: 'error' });
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });

  it("refuses another entry's revision and another tenant's, and malformed ids before any read", async () => {
    for (const other of [{ entry_id: id(9) }, { tenant_id: id(9) }]) {
      state.revisions[OLD] = { ...revision({ title: 'Theirs' }), ...other };
      await expect(compareRevisionAction(ENTRY, OLD)).resolves.toEqual({ ok: false, code: 'error' });
    }
    state.revisions[OLD] = revision({ title: 'Old' });
    state.draft = { ...state.draft, tenant_id: id(9) };
    await expect(compareRevisionAction(ENTRY, OLD)).resolves.toEqual({ ok: false, code: 'error' });
    state.reads = [];
    await expect(compareRevisionAction('x', OLD)).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(compareRevisionAction(ENTRY, {} as string)).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(state.reads).toEqual([]);
  });

  it('no session is `auth`, with nothing read', async () => {
    state.user = null;
    await expect(compareRevisionAction(ENTRY, OLD)).resolves.toEqual({ ok: false, code: 'auth' });
    expect(state.reads).toEqual([]);
  });
});

describe('what a version refers to', () => {
  beforeEach(() => {
    state.revisions[OLD] = revision({ title: 'Old', cover: asset(1), images: [2, 3].map((n) => ({ _key: `k${n}`, value: asset(n) })), related: entry(50) });
    state.tables.asset_list = [file(1), file(2, { archived_at: '2026-12-15T10:00:00Z' })];
    state.tables.trash_list = [{ id: id(2), tenant_id: TENANT, purge_after: '2027-01-14T10:00:00Z' }];
  });

  it('names a single page that is referred to by its label, whatever text it holds', async () => {
    state.revisions[OLD] = revision({ title: 'Old', related: entry(50) });
    state.tables.entry_list!.push({ id: id(50), tenant_id: TENANT, type: 'home', title: 'a@b.example', archived_at: null });
    expect((await compare()).entries).toEqual({ [id(50)]: { state: 'live', title: 'Forsíða' } });
  });

  it('tells a file that is there from one in the trash and one that is gone, and the same of entries', async () => {
    state.tables.entry_list!.push({ id: id(51), tenant_id: TENANT, type: 'work', title: 'Binned', archived_at: '2026-12-15T10:00:00Z' });
    state.tables.trash_list!.push({ id: id(51), tenant_id: TENANT, purge_after: '2027-01-15T10:00:00Z' });
    state.draft = { ...state.draft, data: { related: entry(51) } };
    const { files, entries } = await compare();
    expect(files).toEqual({
      [id(1)]: { state: 'live', url: 'https://signed/t/1' },
      [id(2)]: { state: 'trashed', url: 'https://signed/t/2', purgeAfter: '2027-01-14T10:00:00Z' },
      [id(3)]: { state: 'gone' },
    });
    expect(entries).toEqual({ [id(50)]: { state: 'gone' }, [id(51)]: { state: 'trashed', title: 'Binned', purgeAfter: '2027-01-15T10:00:00Z' } });
  });

  it('a file whose picture cannot be signed is still there', async () => {
    state.unsignable = new Set(['t/1', 'o/1']);
    expect((await compare()).files[id(1)]).toEqual({ state: 'live', url: null });
  });

  it("another tenant's row is no row", async () => {
    state.tables.asset_list = [file(1, { tenant_id: id(9) })];
    expect((await compare()).files[id(1)]).toEqual({ state: 'gone' });
    expect(state.signed).toEqual([]);
  });

  it.each(['asset_list', 'trash_list', 'revision_list'])('a failed read of %s is an error, never a file that is gone', async (table) => {
    state.errors[table] = { code: '57014' };
    await expect(compareRevisionAction(ENTRY, OLD)).resolves.toEqual({ ok: false, code: 'error' });
  });

  it('signs only the pictures of fields that differ', async () => {
    const cover = asset(1);
    state.revisions[NEWEST] = revision({ title: 'New', cover });
    state.draft = { ...state.draft, data: { title: 'Draft', cover } };
    await compare();
    expect(state.signed).toEqual(['t/2']);
  });
});
