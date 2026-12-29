// A replaced draft compared with the draft and taken back (§5.5, WR-16), as an editor's session does it:
// what is shown is what is saved, only this entry's own copies, and the two versions it is bound to. The
// module is a test module with a transform, as in restore-revision.test.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineType, text } from '@litljomi/cms-schema';

type Row = Record<string, unknown>;
const TENANT = '00000000-0000-4000-8000-0000000000f1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const COPY = '00000000-0000-4000-8000-0000000000c1';

const state = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null, copy: null as Record<string, unknown> | null, draft: null as Record<string, unknown> | null, answer: {} as Record<string, unknown>, saves: [] as { name: string; args: Record<string, unknown> }[] }));
const TABLES: Record<string, Row> = { my_tenants: { id: TENANT, slug: 'acme', status: 'active' }, entry_list: { id: ENTRY, tenant_id: TENANT, type: 'sign', slug: null } };
const client = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from: (table: string) => {
    const chain = { select: () => chain, eq: () => chain, in: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: TABLES[table] ?? null, error: null }) };
    return chain;
  },
  async rpc(name: string, args: Row) {
    if (name === 'replaced_draft_by_id') return { data: args.p_id === COPY ? state.copy : null, error: null };
    if (name === 'entry_detail_by_id') return { data: state.draft, error: null };
    state.saves.push({ name, args });
    return { data: 8, error: null, status: 200, ...state.answer };
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
const TYPE = defineType({
  name: 'sign', version: 2, label: 'Sign', fields: { title: text({ label: 'Title' }) }, preview: { title: 'title' }, orderBy: 'title',
  transforms: {
    1: (data) => {
      const { heading, broken, ...rest } = data as Row;
      if (broken) throw new Error('cannot');
      return { ...rest, title: heading };
    },
  },
});
vi.mock('@/modules/registry', () => ({ getType: () => TYPE, getModule: () => undefined }));
const { compareReplacedAction, takeBackDraftAction } = await import('../actions');

beforeEach(() => {
  state.user = { id: 'u1' };
  state.answer = {};
  state.saves = [];
  state.copy = { tenant_id: TENANT, entry_id: ENTRY, data: { heading: 'Eldra', stray: 'y' }, schema_version: 1 };
  state.draft = { tenant_id: TENANT, data: { title: 'Núna' }, schema_version: 2, draft_version: 7 };
});

describe('compareReplacedAction and takeBackDraftAction', () => {
  it('shows the copy and the draft at the current schema, and takes back exactly what was shown', async () => {
    const shown = await compareReplacedAction(ENTRY, COPY);
    expect(shown).toEqual({ ok: true, draftVersion: 7, schemaVersion: 2, dropsFields: true, version: { title: 'Eldra' }, draft: { title: 'Núna' }, files: {}, entries: {} });
    expect(state.saves).toEqual([]);
    await expect(takeBackDraftAction(ENTRY, COPY, 7, 2)).resolves.toEqual({ ok: true, version: 8 });
    expect(state.saves).toEqual([
      { name: 'take_back_draft', args: { p_entry_id: ENTRY, p_replaced_id: COPY, p_expected_version: 7, p_data: { title: 'Eldra' }, p_schema_version: 2, p_title: 'Eldra', p_sort_at: null, p_preview_detail: null } },
    ]);
  });

  it("another entry's copy, another tenant's, and one no longer kept are gone, and nothing is saved", async () => {
    for (const copy of [null, { ...state.copy, entry_id: 'another' }, { ...state.copy, tenant_id: 'another' }]) {
      state.copy = copy;
      await expect(compareReplacedAction(ENTRY, COPY)).resolves.toEqual({ ok: false, code: 'gone' });
      await expect(takeBackDraftAction(ENTRY, COPY, 7, 2)).resolves.toEqual({ ok: false, code: 'gone' });
    }
    expect(state.saves).toEqual([]);
  });

  it('a schema version other than the one compared at saves nothing; the database decides the draft version and the expiry', async () => {
    await expect(takeBackDraftAction(ENTRY, COPY, 7, 1)).resolves.toEqual({ ok: false, code: 'version_conflict' });
    expect(state.saves).toEqual([]);
    state.answer = { data: null, error: { code: 'P0001', message: 'version_conflict' } };
    await expect(takeBackDraftAction(ENTRY, COPY, 6, 2)).resolves.toEqual({ ok: false, code: 'version_conflict' });
    state.answer = { data: null, error: { code: 'P0001', message: 'not_found' } };
    await expect(takeBackDraftAction(ENTRY, COPY, 7, 2)).resolves.toEqual({ ok: false, code: 'gone' });
  });

  it('a copy that cannot be brought to the current schema is neither shown nor taken back', async () => {
    state.copy = { ...state.copy, data: { broken: true } };
    await expect(compareReplacedAction(ENTRY, COPY)).resolves.toEqual({ ok: false, code: 'cannot' });
    await expect(takeBackDraftAction(ENTRY, COPY, 7, 2)).resolves.toEqual({ ok: false, code: 'cannot' });
    expect(state.saves).toEqual([]);
  });

  it('no session is auth, and malformed arguments are invalid, before anything is read', async () => {
    await expect(compareReplacedAction(ENTRY, 'x')).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(takeBackDraftAction(ENTRY, COPY, 0, 2)).resolves.toEqual({ ok: false, code: 'invalid' });
    state.user = null;
    await expect(compareReplacedAction(ENTRY, COPY)).resolves.toEqual({ ok: false, code: 'auth' });
    await expect(takeBackDraftAction(ENTRY, COPY, 7, 2)).resolves.toEqual({ ok: false, code: 'auth' });
  });
});
