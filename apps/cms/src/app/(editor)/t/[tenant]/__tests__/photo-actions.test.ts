// The actions of the photo request (architecture §8.1; decision 120): what they refuse, the one function each calls, that the
// key goes to the editor alone and the database gets its hash, and that the privileged entry is given only what was asked.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TENANT = '00000000-0000-4000-8000-0000000000f1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const REQUEST = '00000000-0000-4000-8000-0000000000c1';
const PLACE = '00000000-0000-4000-8000-0000000000a1';
const ROW = { id: REQUEST, asked: 'x', open: true };

const state = vi.hoisted(() => ({ user: null as string | null, tenant: null as Record<string, unknown> | null, calls: [] as [string, Record<string, unknown>][], answer: {} as Record<string, unknown>, down: false, entry: [] as unknown[][] }));
const client = {
  auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from(table: string) {
    const answer = state.down ? { data: null, error: { code: 'XX000' } } : { data: [ROW], error: null };
    const chain: Record<string, unknown> = { maybeSingle: async () => ({ data: state.tenant, error: null }), then: (done: (a: unknown) => unknown) => Promise.resolve(table === 'photo_request_list' ? answer : { data: [], error: null }).then(done) };
    for (const step of ['select', 'eq', 'order']) chain[step] = () => chain;
    return chain;
  },
  async rpc(name: string, args: Record<string, unknown>) {
    state.calls.push([name, args]);
    return { data: null, error: null, status: 200, ...state.answer };
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
vi.mock('@/privileged/inbox/tray-route', () => {
  const entry = (name: string) => async (...args: unknown[]) => (state.entry.push([name, ...args]), { ok: true });
  return { trayAddressesAsEditor: entry('addresses'), takePhotoAsEditor: entry('take'), declinePhotoAsEditor: entry('decline') };
});
const { closePhotoRequestAction, declinePhotoAction, openPhotoRequestAction, photoAddressesAction, takePhotoAction } = await import('../photo-actions');

const at = { tenant: 'demo', userId: USER };
const asking = { ...at, asked: ' Þrjár myndir ', lastDay: '2027-01-20', shape: 'landscape' as const, minWidth: 1200, minHeight: null };

beforeEach(() => {
  Object.assign(state, { user: USER, tenant: { id: TENANT, slug: 'demo', name: 'Demo', status: 'active' }, calls: [], answer: {}, down: false, entry: [] });
});

it('opens a request: the key goes back once, and its hash alone to the database', async () => {
  state.answer = { data: REQUEST };
  const made = await openPhotoRequestAction(asking);
  expect(made).toEqual({ ok: true, id: REQUEST, key: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), requests: [ROW] });
  const { key } = made as { key: string };
  expect(state.calls).toEqual([['open_photo_request', { p_tenant_id: TENANT, p_asked: 'Þrjár myndir', p_last_day: '2027-01-20', p_shape: 'landscape', p_min_width: 1200, p_min_height: null, p_key_hash: createHash('sha256').update(key).digest('hex') }]]);
  expect(JSON.stringify(state.calls)).not.toContain(key);
});
it('closes one', async () => {
  expect(await closePhotoRequestAction({ ...at, requestId: REQUEST })).toEqual({ ok: true, requests: [ROW] });
  expect(state.calls).toEqual([['close_photo_request', { p_request_id: REQUEST }]]);
});
it('a change that was made and could not be read after it is no failure', async () => {
  state.down = true;
  expect(await openPhotoRequestAction(asking)).toMatchObject({ ok: true, requests: null, key: expect.any(String) });
  expect(await closePhotoRequestAction({ ...at, requestId: REQUEST })).toEqual({ ok: true, requests: null });
});
it.each([
  ['feature_off', 'off'],
  ['too_many', 'too_many'],
  ['last_day', 'last_day'],
  ['tenant_inactive', 'invalid'],
  ['not_found', 'invalid'],
  ['something else', 'error'],
])('says of the refusal %s: %s', async (message, code) => {
  state.answer = { error: { code: 'P0001', message } };
  expect(await openPhotoRequestAction(asking)).toEqual({ ok: false, code });
});

describe('refused, and nothing is called', () => {
  it.each<[string, Partial<typeof state>, string]>([
    ['nobody signed in', { user: null }, 'auth'],
    ['another user than the page was opened for', { user: OTHER }, 'auth'],
    ['a tenant the caller is no member of', { tenant: null }, 'invalid'],
    ['a suspended tenant', { tenant: { id: TENANT, slug: 'demo', name: 'Demo', status: 'suspended' } }, 'invalid'],
  ])('%s', async (_, over, code) => {
    Object.assign(state, over);
    expect(await openPhotoRequestAction(asking)).toEqual({ ok: false, code });
    expect(await closePhotoRequestAction({ ...at, requestId: REQUEST })).toEqual({ ok: false, code });
    expect(state.calls).toEqual([]);
  });
  it.each([
    ['nothing asked', { asked: ' ' }],
    ['too much', { asked: 'x'.repeat(501) }],
    ['a day that is none', { lastDay: '2027-02-30' }],
    ['a moment', { lastDay: '2027-01-20T10:00:00Z' }],
    ['another shape', { shape: 'round' }],
    ['a side of nothing', { minWidth: 0 }],
    ['anything beside', { key: 'x' }],
  ])('%s', async (_, over) => {
    expect(await openPhotoRequestAction({ ...asking, ...over } as typeof asking)).toEqual({ ok: false, code: 'invalid' });
    expect(state.calls).toEqual([]);
  });
  it('ids that are none, and more places than a request has', async () => {
    const no = { ok: false, code: 'invalid' };
    expect(await closePhotoRequestAction({ ...at, requestId: 'x' })).toEqual(no);
    expect(await takePhotoAction({ ...at, placeId: '../x' })).toEqual(no);
    expect(await declinePhotoAction({ ...at, placeId: '' })).toEqual(no);
    for (const placeIds of [[], ['x'], Array.from({ length: 41 }, () => PLACE)]) expect(await photoAddressesAction({ ...at, placeIds })).toEqual(no);
    expect([state.calls, state.entry]).toEqual([[], []]);
  });
});

it('the tray is the privileged entry\'s, which is given the tenant\'s name, whom the page was opened for, and ids', async () => {
  await photoAddressesAction({ ...at, placeIds: [PLACE] });
  await takePhotoAction({ ...at, placeId: PLACE });
  await declinePhotoAction({ ...at, placeId: PLACE });
  expect(state.entry).toEqual([
    ['addresses', { ...at, placeIds: [PLACE] }, [PLACE]],
    ['take', { ...at, placeId: PLACE }, PLACE],
    ['decline', { ...at, placeId: PLACE }, PLACE],
  ]);
});
