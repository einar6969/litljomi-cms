// @vitest-environment jsdom
// WR-13: what the save of a tab that is hidden or closed carries, how it is sent, and what its answers mean;
// and the note, without content, that something typed did not go out.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeOf, EXIT_BYTES, exitCreate, exitSave } from '../exit-save';
import { isMissing, LEFT_KEY_PREFIX, leftKey, leftStore } from '../left-unsaved';
import { announceSignOut } from '../unsaved';

const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const save = exitSave({ tenantSlug: 'acme', userId: USER, schemaVersion: 2 });

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());
const answering = (response: Partial<Response>) => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Partial<Response>>>(async () => response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

describe('changeOf', () => {
  it('names only the fields that differ, whatever their keys’ order, and those that are gone', () => {
    expect(changeOf({ a: 1, b: { x: 1, y: 2 }, c: 'x', d: [] }, { a: 2, b: { y: 2, x: 1 }, d: [], e: null })).toEqual({ set: { a: 2, e: null }, unset: ['c'] });
    expect(changeOf({ a: 1 }, { a: 1 })).toEqual({ set: {}, unset: [] });
    // `undefined` is no value: JSON would drop it, and the field would stay as it was.
    expect(changeOf({ a: 1, b: 1 }, { a: undefined, b: 1, c: undefined })).toEqual({ set: {}, unset: ['a'] });
  });
});

describe('exitSave', () => {
  it('sends the change as JSON to the tenant’s own endpoint, in a request that outlives the page', async () => {
    const fetch = answering({ type: 'basic', status: 200, json: async () => ({ ok: true, version: 4 }) });
    await expect(save(ENTRY, 3, { set: { title: 'x' }, unset: ['excerpt'] })).resolves.toEqual({ ok: true, version: 4 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/t/acme/save-draft');
    expect(init).toMatchObject({ method: 'POST', keepalive: true, redirect: 'manual', credentials: 'same-origin', headers: { 'content-type': 'application/json' } });
    expect(JSON.parse(init.body as string)).toEqual({ user: USER, schemaVersion: 2, entry: { id: ENTRY, expectedVersion: 3 }, set: { title: 'x' }, unset: ['excerpt'] });
    await save(ENTRY, 3, { set: {}, unset: [] }, true);
    expect(JSON.parse(fetch.mock.calls[1]![1].body as string).entry).toEqual({ id: ENTRY, expectedVersion: 3, over: true });
  });

  it('the first save of a new entry carries everything written and the form\u2019s key, and is refused by its size alike', async () => {
    const fetch = answering({ type: 'basic', status: 200, json: async () => ({ ok: true, version: 1, entryId: ENTRY }) });
    const create = exitCreate({ tenantSlug: 'acme', userId: USER, schemaVersion: 2, type: 'sign' });
    await expect(create('k1', { title: 'x', body: undefined })).resolves.toEqual({ ok: true, version: 1, entryId: ENTRY });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/t/acme/save-draft');
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(init.body as string)).toEqual({ user: USER, schemaVersion: 2, create: { type: 'sign', key: 'k1' }, set: { title: 'x' } });
    expect(create('k1', { title: 'x'.repeat(EXIT_BYTES) })).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('a redirect or a 401 is a lost session, anything else unexpected an error', async () => {
    for (const [response, code] of [[{ type: 'opaqueredirect', status: 0 }, 'auth'], [{ type: 'basic', status: 401 }, 'auth'], [{ type: 'basic', status: 404 }, 'error'], [{ type: 'basic', status: 413 }, 'error'], [{ type: 'basic', status: 500 }, 'error']] as const) {
      answering(response as Partial<Response>);
      await expect(save(ENTRY, 3, { set: {}, unset: [] })).resolves.toEqual({ ok: false, code });
    }
  });

  it('sends nothing past what a browser lets such a request carry, counted in bytes', () => {
    const fetch = answering({ type: 'basic', status: 200, json: async () => ({ ok: true, version: 4 }) });
    // Two bytes a letter: under the limit in letters, over it in bytes.
    expect(save(ENTRY, 3, { set: { text: 'ð'.repeat(EXIT_BYTES / 2) }, unset: [] })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the note that something was left unsaved', () => {
  const AT = '2026-12-28T12:00:00.000Z';

  it('is under the user’s and the entry’s ids, says only when and at which version, and signing out removes it', () => {
    const store = leftStore(USER);
    store.write(ENTRY, { version: 3, at: AT, text: 'Leyndarmál' } as never);
    expect(localStorage.getItem(leftKey(USER, ENTRY))).toBe(JSON.stringify({ version: 3, at: AT }));
    expect(store.read(ENTRY)).toEqual({ version: 3, at: AT });
    expect(leftStore('00000000-0000-4000-8000-0000000000b2').read(ENTRY)).toBeNull();
    localStorage.setItem('annað', 'x');
    announceSignOut();
    expect(Object.keys(localStorage)).toEqual(['annað']);
  });

  it.each(['{', '{}', JSON.stringify({ version: 0, at: AT }), JSON.stringify({ version: '3', at: AT }), JSON.stringify({ version: 3, at: 'x' }), 'null'])('reads %s as none', (raw) => {
    localStorage.setItem(`${LEFT_KEY_PREFIX}${USER}:${ENTRY}`, raw);
    expect(leftStore(USER).read(ENTRY)).toBeNull();
  });

  it('never throws when the storage refuses, and has none without a user', () => {
    const refusing = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } } as unknown as Storage;
    const store = leftStore(USER, refusing);
    store.write(ENTRY, { version: null, at: AT });
    store.clear(ENTRY);
    expect(store.read(ENTRY)).toBeNull();
    leftStore('').write(ENTRY, { version: null, at: AT });
    expect(localStorage.length).toBe(0);
  });

  it('is missing unless a save was on its way, the draft is past it, and this editor saved it last', () => {
    expect(isMissing({ version: 3, at: AT }, { version: 4, mine: true })).toBe(false);
    expect(isMissing({ version: 3, at: AT }, { version: 3, mine: true })).toBe(true);
    expect(isMissing({ version: 3, at: AT }, { version: 4, mine: false })).toBe(true);
    expect(isMissing({ version: null, at: AT }, { version: 9, mine: true })).toBe(true);
  });
});
