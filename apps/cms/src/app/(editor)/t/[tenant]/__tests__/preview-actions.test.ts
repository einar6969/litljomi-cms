import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null, tables: {} as Record<string, unknown>, detail: null as unknown, reads: [] as string[], fails: false }));
const fake = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
  from(table: string) {
    state.reads.push(table);
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      in: () => chain,
      order: () => chain,
      range: async () => (state.fails ? { data: null, error: { code: '57014' } } : { data: [], error: null }),
      maybeSingle: async () => ({ data: state.tables[table] ?? null, error: null }),
    };
    return chain;
  },
  rpc: async () => ({ data: state.detail, error: null, status: 200 }),
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: async () => fake }));
const { previewPagesAction } = await import('../preview-actions');

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const [slug, type] = ['dld', 'news'];

beforeEach(() => {
  state.user = { id: 'u1' };
  state.reads = [];
  state.fails = false;
  state.tables = { entry_list: { id: ENTRY, tenant_id: TENANT_ID, type, slug: 'x' }, my_tenants: { id: TENANT_ID, slug, status: 'active' } };
  state.detail = { tenant_id: TENANT_ID, type, data: {} };
});

const NOTHING_READ = expect.not.arrayContaining(['revision_list']);

it("the entry's other pages, by its saved draft", async () => {
  state.detail = { tenant_id: TENANT_ID, type, data: { date: '2026-01-01' } };
  expect(await previewPagesAction(ENTRY)).toEqual(['/frettir', '/']);
  expect(state.reads).toContain('revision_list');
});

it('null, with no published entry read: signed out, no such entry, another tenant or none, a malformed id', async () => {
  state.user = null;
  expect([await previewPagesAction(ENTRY), state.reads]).toEqual([null, []]);
  state.user = { id: 'u1' };
  expect([await previewPagesAction('x'), state.reads]).toEqual([null, []]);
  state.tables.my_tenants = null;
  expect([await previewPagesAction(ENTRY), state.reads]).toEqual([null, NOTHING_READ]);
  state.tables = { ...state.tables, my_tenants: { id: TENANT_ID, slug, status: 'active' } };
  state.detail = { tenant_id: 'other', type, data: {} };
  expect([await previewPagesAction(ENTRY), state.reads]).toEqual([null, NOTHING_READ]);
  state.tables.entry_list = null;
  expect([await previewPagesAction(ENTRY), state.reads]).toEqual([null, NOTHING_READ]);
});

it('null when the published entries can not be read, so that a form keeps the pages it has', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  state.fails = true;
  expect(await previewPagesAction(ENTRY)).toBeNull();
  expect(state.reads).toContain('revision_list');
  said.mockRestore();
});
