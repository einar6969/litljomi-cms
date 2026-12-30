// „I am here“ (t/[tenant]/here) and the actions on notes and „Allt er rétt“ (people-actions.ts; decision 117): what
// they refuse, which one function each calls, and that none asks for a publication.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TENANT = '00000000-0000-4000-8000-0000000000f1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const NOTE = '00000000-0000-4000-8000-0000000000a1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';

const state = vi.hoisted(() => ({ user: null as string | null, tenant: null as Record<string, unknown> | null, calls: [] as [string, Record<string, unknown>][], answer: {} as Record<string, unknown>, reads: [] as string[], rows: {} as Record<string, unknown[]>, down: '' }));
const client = {
  auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    state.reads.push(table);
    const answer = table === state.down ? { data: null, error: { code: 'XX000' } } : { data: state.rows[table] ?? [], error: null };
    const chain: Record<string, unknown> = { maybeSingle: async () => ({ data: table === 'my_tenants' ? state.tenant : null, error: null }), then: (done: (a: unknown) => unknown) => Promise.resolve(answer).then(done) };
    for (const step of ['select', 'eq', 'in', 'order', 'is', 'limit']) chain[step] = () => chain;
    return chain;
  },
  async rpc(name: string, args: Record<string, unknown>) {
    state.calls.push([name, args]);
    return { data: null, error: null, status: 200, ...state.answer };
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
vi.mock('@/modules/registry', () => ({ getType: () => undefined, getModule: () => ({ structure: [], review: { staff: 6 } }) }));
const { POST } = await import('../here/route');
const { addNoteAction, changeNoteAction, confirmTypeAction, removeNoteAction } = await import('../people-actions');

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request('http://localhost/t/demo/here', { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers }, body: JSON.stringify(body) }), { params: Promise.resolve({ tenant: 'demo' }) });

beforeEach(() => {
  Object.assign(state, { user: USER, tenant: { id: TENANT, slug: 'demo', name: 'Demo', status: 'active' }, calls: [], answer: {}, reads: [], down: '', rows: { entry_list: [{ id: ENTRY }], entry_note_list: [{ id: NOTE }] } });
});

describe('POST /t/<tenant>/here', () => {
  it('notes a visit, an open entry and its closing, each by one function', async () => {
    expect(await (await post({ user: USER })).json()).toEqual({ others: [] });
    state.answer = { data: [OTHER] };
    const open = await post({ user: USER, open: { id: ENTRY, version: 3 } });
    expect(await open.json()).toEqual({ others: [OTHER] });
    expect(open.headers.get('cache-control')).toBe('private, no-store');
    expect(await (await post({ user: USER, close: ENTRY })).json()).toEqual({ others: [] });
    expect(state.calls).toEqual([
      ['note_visit', { p_tenant_id: TENANT }],
      ['open_entry', { p_entry_id: ENTRY, p_version: 3 }],
      ['close_entry', { p_entry_id: ENTRY }],
    ]);
  });
  it.each([
    ['another site', { user: USER }, { 'sec-fetch-site': 'cross-site' }, 403],
    ['a form post', { user: USER }, { 'content-type': 'text/plain' }, 400],
    ['no user', {}, {}, 400],
    ['two things at once', { user: USER, close: ENTRY, open: { id: ENTRY, version: 1 } }, {}, 400],
    ['a version of 0', { user: USER, open: { id: ENTRY, version: 0 } }, {}, 400],
    ['the page of another user', { user: OTHER }, {}, 401],
  ])('refuses %s, and calls nothing', async (_, body, headers, status) => {
    expect((await post(body, headers as Record<string, string>)).status).toBe(status);
    expect(state.calls).toEqual([]);
  });
  it('refuses a lost session, a tenant that is not theirs, and a suspended one', async () => {
    state.user = null;
    expect((await post({ user: USER })).status).toBe(401);
    state.user = USER;
    state.tenant = { ...state.tenant, status: 'suspended' };
    expect((await post({ user: USER })).status).toBe(404);
    state.tenant = null;
    expect((await post({ user: USER })).status).toBe(404);
    expect(state.calls).toEqual([]);
  });
  it("answers the database's refusal without its words", async () => {
    for (const code of ['P0001', '23503', '42501']) {
      state.answer = { error: { code, message: 'not_found' }, status: 400 };
      expect((await post({ user: USER, open: { id: ENTRY, version: 1 } })).status).toBe(404);
    }
    state.answer = { error: { code: 'XX000', message: 'secret detail' }, status: 500 };
    const failed = await post({ user: USER, open: { id: ENTRY, version: 1 } });
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain('secret');
  });
});

it("an entry that is not the address's tenant's is not found, and nothing is written, by whoever edits both", async () => {
  state.rows = {};
  expect((await post({ user: USER, open: { id: ENTRY, version: 1 } })).status).toBe(404);
  expect(await addNoteAction({ tenant: 'demo', userId: USER, entryId: ENTRY, field: null, text: 'x', remindOn: null })).toEqual({ ok: false, code: 'not_found' });
  expect(await changeNoteAction({ tenant: 'demo', userId: USER, entryId: ENTRY, noteId: NOTE, text: 'x', remindOn: null })).toEqual({ ok: false, code: 'not_found' });
  // One that is gone already is no error.
  expect(await removeNoteAction({ tenant: 'demo', userId: USER, entryId: ENTRY, noteId: NOTE })).toEqual({ ok: true, notes: [] });
  expect(state.calls).toEqual([]);
});

it('a page of another user writes nothing in the name of the one signed in now, and reads nothing (117.1)', async () => {
  const page = { tenant: 'demo', userId: OTHER, entryId: ENTRY };
  const answers = [
    await addNoteAction({ ...page, field: null, text: 'x', remindOn: null }),
    await changeNoteAction({ ...page, noteId: NOTE, text: 'x', remindOn: null }),
    await removeNoteAction({ ...page, noteId: NOTE }),
    await confirmTypeAction({ tenant: 'demo', userId: OTHER, type: 'staff' }),
  ];
  expect(answers).toEqual(answers.map(() => ({ ok: false, code: 'auth' })));
  expect([state.calls, state.reads]).toEqual([[], []]);
});

it('a suspended site takes no note and no confirmation, and neither does one the caller has no part in', async () => {
  for (const tenant of [{ ...state.tenant, status: 'suspended' }, null]) {
    state.tenant = tenant;
    const page = { tenant: 'demo', userId: USER, entryId: ENTRY };
    const answers = [
      await addNoteAction({ ...page, field: null, text: 'x', remindOn: null }),
      await changeNoteAction({ ...page, noteId: NOTE, text: 'x', remindOn: null }),
      await removeNoteAction({ ...page, noteId: NOTE }),
      await confirmTypeAction({ tenant: 'demo', userId: USER, type: 'staff' }),
    ];
    expect(answers).toEqual(answers.map(() => ({ ok: false, code: 'invalid' })));
  }
  expect(state.calls).toEqual([]);
});

describe('notes', () => {
  it('one that was written is no failure when they cannot be read after it: tried again, it would be there twice', async () => {
    state.down = 'entry_note_list';
    expect(await addNoteAction({ tenant: 'demo', userId: USER, entryId: ENTRY, field: null, text: 'x', remindOn: null })).toEqual({ ok: true, notes: null });
    expect(state.calls).toHaveLength(1);
  });

  const note = { tenant: 'demo', userId: USER, entryId: ENTRY, field: 'price', text: '  Athuga gjaldið  ', remindOn: '2027-04-01' };
  it('adds, changes and removes by one function each, and answers with the notes as stored', async () => {
    expect(await addNoteAction(note)).toEqual({ ok: true, notes: [{ id: NOTE }] });
    await changeNoteAction({ tenant: 'demo', userId: USER, entryId: ENTRY, noteId: NOTE, text: 'Nýtt', remindOn: null });
    await removeNoteAction({ tenant: 'demo', userId: USER, entryId: ENTRY, noteId: NOTE });
    expect(state.calls).toEqual([
      ['add_entry_note', { p_entry_id: ENTRY, p_field: 'price', p_text: 'Athuga gjaldið', p_remind_on: '2027-04-01' }],
      ['change_entry_note', { p_note_id: NOTE, p_text: 'Nýtt', p_remind_on: null }],
      ['remove_entry_note', { p_note_id: NOTE }],
    ]);
  });
  it.each([
    ['an empty text', { text: '   ' }],
    ['1,001 characters', { text: 'á'.repeat(1001) }],
    ['a day that is none', { remindOn: '2027-02-30' }],
    ['a path for a field', { field: 'a.b' }],
    ['more than it asks for', { author: OTHER }],
  ])('refuses %s, and calls nothing', async (_, change) => {
    expect(await addNoteAction({ ...note, ...change })).toEqual({ ok: false, code: 'invalid' });
    expect(state.calls).toEqual([]);
  });
  it('tells a full entry and a note that is gone apart from any other failure', async () => {
    for (const [message, code] of [['too_many_notes', 'too_many'], ['not_found', 'not_found'], ['tenant_inactive', 'error']] as const) {
      state.answer = { error: { code: 'P0001', message }, status: 400 };
      expect(await addNoteAction(note)).toEqual({ ok: false, code });
    }
  });
});

describe('„Allt er rétt“', () => {
  it('writes the confirmation and nothing else: no publish, no release, no other read or write (117.11)', async () => {
    state.answer = { data: '2026-12-30' };
    expect(await confirmTypeAction({ tenant: 'demo', userId: USER, type: 'staff' })).toEqual({ ok: true, on: '2026-12-30' });
    expect(state.calls).toEqual([['confirm_type', { p_tenant_id: TENANT, p_type: 'staff' }]]);
    expect(state.reads).toEqual(['my_tenants']);
  });
  it('only for a type the module says goes stale', async () => {
    expect(await confirmTypeAction({ tenant: 'demo', userId: USER, type: 'news' })).toEqual({ ok: false, code: 'invalid' });
    expect(state.calls).toEqual([]);
  });
});
