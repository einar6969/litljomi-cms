// The route behind „Sýna eldri“ (account/activity; decision 111.5): who may ask, what it accepts, and that
// its answer is worded lines with no account in them.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ user: null as { id: string } | null, tenant: null as object | null }));
const client = {
  auth: { getUser: async () => ({ data: { user: state.user }, error: state.user ? null : { name: 'AuthSessionMissingError' } }) },
  from: () => {
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: state.tenant, error: null }) };
    return chain;
  },
};
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
vi.mock('@/modules/registry', () => ({ getModule: () => ({ structure: [{ type: 'news', label: 'Fréttir' }] }), getType: () => undefined }));
const older = vi.hoisted(() => vi.fn());
vi.mock('@/editor/server/tenant-overview', () => ({ loadOlderActivity: older }));
const people = vi.hoisted(() => vi.fn());
vi.mock('@/privileged/editors/people-route', () => ({ tenantPeopleAsEditor: people }));

const { GET } = await import('../account/activity/route');

const TENANT_ID = '00000000-0000-4000-8000-0000000000f1';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const STAFF = '00000000-0000-4000-8000-0000000000aa';
const AT = '2026-12-17T10:00:00.123456+00:00';
const KEY = `p:${ENTRY}`;
const NEXT = { at: '2026-12-01T10:00:00.654321+00:00', key: 'a:77' };
const saved = { at: AT, key: `s:${ENTRY}`, kind: 'saved', actor: STAFF, entry_id: ENTRY, entry_type: 'news', title: 'Frétt', slug: null, first_published_at: null, archived_at: null, latest: null, confirmed_at: null, asset_id: null, filename: null, mime: null, fields: null };
const get = (query: Record<string, string> = {}, headers: Record<string, string> = {}) =>
  GET(new Request(`http://localhost/t/acme/account/activity?${new URLSearchParams(query).toString()}`, { headers }), { params: Promise.resolve({ tenant: 'acme' }) });

const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
beforeEach(() => {
  errors.mockClear();
  state.user = { id: 'u1' };
  state.tenant = { id: TENANT_ID, slug: 'acme', name: 'Acme', status: 'active' };
  older.mockReset().mockResolvedValue({ ok: true, value: { groups: [{ day: '2026-12-17', kind: 'saved', actor: STAFF, rows: [saved] }], next: NEXT, states: new Map(), thumbs: new Map(), files: new Set() } });
  people.mockReset().mockResolvedValue({ ok: true, you: 'u1', people: [{ id: STAFF, name: null, litljomi: true }], invitations: 0 });
});

describe('the activity route', () => {
  it('answers worded lines and the next cursor, never stored, and never whose act names nobody', async () => {
    const response = await get({ at: AT, key: KEY });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const text = await response.text();
    expect(text).not.toContain(STAFF);
    expect(JSON.parse(text)).toMatchObject({ lines: [{ lead: 'Breytingar vistaðar á', what: 'Frétt' }], next: NEXT });
    expect(older).toHaveBeenCalledExactlyOnceWith(client, { tenantId: TENANT_ID, structure: [{ type: 'news', label: 'Fréttir' }], showWaiting: false, mediaPathOf: expect.any(Function), before: { at: AT, key: KEY } });
    expect(people).toHaveBeenCalledExactlyOnceWith('acme');
  });

  it('starts at the newest without a cursor, and leaves out what the page lists with every waiting entry', async () => {
    await get({ breytingar: '1' });
    expect(older.mock.calls[0]![1]).toMatchObject({ before: null, showWaiting: true });
  });

  it.each([
    ['a time alone', { at: AT }],
    ['a key alone', { key: KEY }],
    ['a time that is none', { at: 'í gær', key: KEY }],
    ['a time without a zone', { at: '2026-12-17T10:00:00', key: KEY }],
    ['a key of no kind', { at: AT, key: `x:${ENTRY}` }],
    ['a key with more after it', { at: AT, key: `${KEY})` }],
  ])('refuses %s, and reads nothing', async (_name, query) => {
    expect((await get(query)).status).toBe(400);
    expect(older).not.toHaveBeenCalled();
    expect(people).not.toHaveBeenCalled();
  });

  it.each([
    ['another origin', 403, () => undefined, { 'sec-fetch-site': 'cross-site' }],
    ['no session', 401, () => (state.user = null), {}],
    ['a tenant the editor is not in', 404, () => (state.tenant = null), {}],
    ['a suspended tenant', 404, () => (state.tenant = { ...state.tenant, status: 'suspended' }), {}],
  ])('refuses %s, and reads nothing', async (_name, code, arrange, headers) => {
    arrange();
    expect((await get({}, headers as Record<string, string>)).status).toBe(code);
    expect(older).not.toHaveBeenCalled();
    expect(people).not.toHaveBeenCalled();
  });

  it('shows the lines without names when those cannot be read', async () => {
    people.mockRejectedValue(new Error('auth admin: secret'));
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Annar ritstjóri vistaði');
  });

  it('answers a failed read with no message', async () => {
    older.mockResolvedValue({ ok: false, code: '42501' });
    const response = await get();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'error' });
  });
});
