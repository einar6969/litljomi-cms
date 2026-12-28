// The route that names a history's publishers (decision 95): what it accepts, and that no answer can be
// stored or shared. Whom it names is privileged/editors' (its own tests).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const named = vi.hoisted(() => vi.fn());
vi.mock('@/privileged/editors/publishers-route', () => ({ historyPublishersAsEditor: named }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn() }));
const { GET } = await import('../account/publishers/route');

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const PUBLISHERS = [{ id: '00000000-0000-4000-8000-0000000000b2', name: 'Jóna Jónsdóttir', litljomi: false }];
const get = (query: string, headers: Record<string, string> = {}) =>
  GET(new Request(`http://localhost/t/acme/account/publishers${query}`, { headers }), { params: Promise.resolve({ tenant: 'acme' }) });

const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
beforeEach(() => {
  errors.mockClear();
  named.mockReset().mockResolvedValue({ ok: true, publishers: PUBLISHERS, savedBy: 'Jóna Jónsdóttir', draftVersion: 7 });
});

describe('the publishers route', () => {
  it('answers for the entry and the tenant of the address, private and never stored', async () => {
    const response = await get(`?entry=${ENTRY}`, { 'sec-fetch-site': 'same-origin' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ publishers: PUBLISHERS, savedBy: 'Jóna Jónsdóttir', draftVersion: 7 });
    expect(named).toHaveBeenCalledExactlyOnceWith('acme', ENTRY, null);
  });

  it('passes on where the page starts, to the microsecond', async () => {
    const at = '2026-12-01T10:00:00.123456+00:00';
    await get(`?${new URLSearchParams({ entry: ENTRY, at, id: ENTRY }).toString()}`);
    expect(named).toHaveBeenCalledExactlyOnceWith('acme', ENTRY, { at, id: ENTRY });
  });

  it.each([
    ['half a place in the history', `?entry=${ENTRY}&id=${ENTRY}`, {}, 400],
    ['a place that is no time', `?entry=${ENTRY}&at=now&id=${ENTRY}`, {}, 400],
    ['no entry', '', {}, 400],
    ['an entry that is no id', '?entry=frettir', {}, 400],
    ['a request another site started', `?entry=${ENTRY}`, { 'sec-fetch-site': 'cross-site' }, 403],
    ['a request from another subdomain', `?entry=${ENTRY}`, { 'sec-fetch-site': 'same-site' }, 403],
  ])('%s: refused before anything is read', async (_name, query, headers, status) => {
    const response = await get(query, headers as Record<string, string>);
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(named).not.toHaveBeenCalled();
  });

  it.each([
    ['auth', 401],
    ['error', 404],
  ])('a refusal (%s) is %i, never stored', async (code, status) => {
    named.mockResolvedValue({ ok: false, code });
    const response = await get(`?entry=${ENTRY}`);
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('a failure is 500 without its text, and is logged', async () => {
    named.mockRejectedValue(new Error('getUserById: 500'));
    const response = await get(`?entry=${ENTRY}`);
    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.text()).not.toContain('getUserById');
    expect(errors).toHaveBeenCalledOnce();
  });
});
