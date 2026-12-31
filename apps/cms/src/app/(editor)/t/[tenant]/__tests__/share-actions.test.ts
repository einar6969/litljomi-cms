// The actions of „Deila forskoðun“ (architecture §7.5): what they refuse, the one function each calls, and that the key
// goes to the editor alone and the database gets its hash.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TENANT = '00000000-0000-4000-8000-0000000000f1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const ANSWER = '00000000-0000-4000-8000-0000000000a1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const LINK = { id: '1', question: 'x', copy: 1, draft_version: 3, ends_at: '2027-01-11T12:00:00Z', files_changed: false };

const state = vi.hoisted(() => ({ user: null as string | null, tenant: null as Record<string, unknown> | null, calls: [] as [string, Record<string, unknown>][], answer: {} as Record<string, unknown>, rows: {} as Record<string, unknown[]>, down: '', previews: { ok: true } as Record<string, unknown>, asked: 0 }));
const client = {
  auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const answer = table === state.down ? { data: null, error: { code: 'XX000' } } : { data: state.rows[table] ?? [], error: null };
    const chain: Record<string, unknown> = {
      maybeSingle: async () => (table === 'my_tenants' ? { data: state.tenant, error: null } : { ...answer, data: answer.data?.[0] ?? null }),
      then: (done: (a: unknown) => unknown) => Promise.resolve(answer).then(done),
    };
    for (const step of ['select', 'eq', 'order', 'is', 'limit']) chain[step] = () => chain;
    return chain;
  },
  async rpc(name: string, args: Record<string, unknown>) {
    state.calls.push([name, args]);
    return { data: null, error: null, status: 200, ...state.answer };
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
vi.mock('@/privileged/preview/share-route', () => ({
  draftPreviews: async () => {
    state.asked += 1;
    return state.previews;
  },
}));
const { closeSharedPreviewAction, removePreviewAnswerAction, sharePreviewAction, updateSharedPreviewAction } = await import('../share-actions');

const at = { tenant: 'demo', userId: USER, entryId: ENTRY };
const all = [
  () => sharePreviewAction({ ...at, version: 3, question: 'Er þetta rétt?' }),
  () => updateSharedPreviewAction({ ...at, version: 3 }),
  () => closeSharedPreviewAction(at),
  () => removePreviewAnswerAction({ ...at, answerId: ANSWER }),
];

beforeEach(() => {
  Object.assign(state, { user: USER, tenant: { id: TENANT, slug: 'demo', name: 'Demo', status: 'active' }, calls: [], answer: {}, down: '', previews: { ok: true }, asked: 0, rows: { entry_list: [{ id: ENTRY }], preview_answer_list: [{ id: ANSWER }], shared_preview_list: [LINK] } });
});

it('makes a link: the key goes back once, and its hash alone to the database', async () => {
  const made = await sharePreviewAction({ ...at, version: 3, question: '  Er þetta rétt? ' });
  expect(made).toMatchObject({ ok: true, key: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), shared: { link: LINK } });
  const key = (made as { key: string }).key;
  expect(state.calls).toEqual([['share_preview', { p_entry_id: ENTRY, p_expected_version: 3, p_question: 'Er þetta rétt?', p_key_hash: createHash('sha256').update(key).digest('hex') }]]);
  expect(JSON.stringify(state.calls)).not.toContain(key);
});

it('updates, closes and removes, each by one function', async () => {
  for (const act of all.slice(1)) expect(await act()).toMatchObject({ ok: true });
  expect(state.calls).toEqual([
    ['update_shared_preview', { p_entry_id: ENTRY, p_expected_version: 3 }],
    ['close_shared_preview', { p_entry_id: ENTRY }],
    ['remove_preview_answer', { p_answer_id: ANSWER }],
  ]);
  expect(state.asked).toBe(1);
});

it('a change that was made and could not be read after it is no failure', async () => {
  state.down = 'shared_preview_list';
  expect(await sharePreviewAction({ ...at, version: 3, question: 'x' })).toMatchObject({ ok: true, shared: null, key: expect.any(String) });
});

describe('refused, and nothing is called', () => {
  it.each<[string, Partial<typeof state>, string]>([
    ['nobody signed in', { user: null }, 'auth'],
    ['another user than the page was opened for', { user: OTHER }, 'auth'],
    ['a tenant the caller is no member of', { tenant: null }, 'invalid'],
    ['a suspended tenant', { tenant: { id: TENANT, slug: 'demo', name: 'Demo', status: 'suspended' } }, 'invalid'],
  ])('%s', async (_, over, code) => {
    Object.assign(state, over);
    for (const act of all) expect(await act()).toEqual({ ok: false, code });
    expect(state.calls).toEqual([]);
  });
  it("another tenant's entry, and one in the trash", async () => {
    state.rows.entry_list = [];
    for (const act of all.slice(0, 3)) expect(await act()).toEqual({ ok: false, code: 'not_found' });
    expect(state.calls).toEqual([]);
    expect(state.asked).toBe(0);
  });
  it('a question of nothing, one too long, and anything beside', async () => {
    for (const input of [{ ...at, version: 3, question: ' ' }, { ...at, version: 3, question: 'x'.repeat(501) }, { ...at, version: 0, question: 'x' }, { ...at, version: 3, question: 'x', data: {} }]) expect(await sharePreviewAction(input)).toEqual({ ok: false, code: 'invalid' });
    expect(state.calls).toEqual([]);
  });
  it('a draft that can not be previewed, with its fields', async () => {
    for (const [previews, expected] of [
      [{ ok: false, failure: 'draft_invalid', fields: ['startDate'] }, { ok: false, code: 'draft_invalid', fields: ['startDate'] }],
      [{ ok: false, failure: 'preview_unavailable' }, { ok: false, code: 'unavailable' }],
      [{ ok: false, failure: 'site_required' }, { ok: false, code: 'unavailable' }],
      [{ ok: false, failure: 'auth' }, { ok: false, code: 'auth' }],
    ] as const) {
      state.previews = previews;
      expect(await all[0]!()).toEqual(expected);
      expect(await all[1]!()).toEqual(expected);
    }
    expect(state.calls).toEqual([]);
  });
  it('an answer of another entry is not removed, and is no error', async () => {
    state.rows.preview_answer_list = [];
    expect(await all[3]!()).toMatchObject({ ok: true });
    expect(state.calls).toEqual([]);
  });
});

it.each([
  ['version_conflict', 'conflict'],
  ['feature_off', 'off'],
  ['not_open', 'not_open'],
  ['trashed', 'not_found'],
  ['tenant_inactive', 'invalid'],
  ['something else', 'error'],
])('says what the database refused: %s', async (message, code) => {
  state.answer = { error: { code: 'P0001', message }, status: 400 };
  expect(await all[0]!()).toEqual({ ok: false, code });
});
