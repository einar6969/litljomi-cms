// @vitest-environment node
// Removing a refused upload (architecture §5.6; decision 122.7): only what is refused here too, only at the tenant's own
// path, never a file of the library, and the secret-key client only once the checks have passed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { discardRefused } from '../discard';

vi.mock('server-only', () => ({}));

const ID = '00000000-0000-4000-8000-0000000000a1';
const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'demo', name: 'Demo', status: 'active' as const };
const OTHER = { ...TENANT, slug: 'labak' };
const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path d="M1 1h2"/></svg>';
const BAD = GOOD.replace('<path', '<script/><path');

const state = { registered: null as { id: string } | null, readError: null as { code: string } | null, object: GOOD as string | Uint8Array | null, removeError: null as { message: string } | null, admins: 0, calls: [] as unknown[][] };
beforeEach(() => Object.assign(state, { registered: null, readError: null, object: BAD, removeError: null, admins: 0, calls: [] }));

const editor = { from: (table: string) => ({ select: () => ({ eq: (column: string, value: string) => ({ maybeSingle: async () => (state.calls.push([table, column, value]), { data: state.registered, error: state.readError }) }) }) }) };
const bucket = {
  download: async (path: string) => (state.calls.push(['download', path]), state.object === null ? { data: null, error: { message: 'not found' } } : { data: new Blob([state.object as BlobPart]), error: null }),
  remove: async (paths: string[]) => (state.calls.push(['remove', ...paths]), { data: [], error: state.removeError }),
};
const deps = { editor: editor as never, admin: () => (state.admins++, { storage: { from: (name: string) => (state.calls.push([name]), bucket) } }) as never };
const path = (name: string) => `${TENANT.id}/${ID}/${name}`;
const removals = () => state.calls.filter(([what]) => what === 'remove');

describe('discardRefused', () => {
  it('removes an SVG the reader refuses, at the tenant’s own path', async () => {
    await expect(discardRefused(deps, TENANT, ID, 'merki.svg')).resolves.toBe('removed');
    expect(state.calls).toEqual([['asset_list', 'id', ID], ['media-private'], ['download', path('merki.svg')], ['remove', path('merki.svg')]]);
  });

  it('keeps one the reader takes, but not in a tenant that takes none', async () => {
    state.object = GOOD;
    await expect(discardRefused(deps, TENANT, ID, 'merki.svg')).resolves.toBe('kept');
    expect(removals()).toEqual([]);
    await expect(discardRefused(deps, OTHER, ID, 'merki.svg')).resolves.toBe('removed');
  });

  it('removes markup under another name, and keeps every kind the library has', async () => {
    for (const object of [BAD, GOOD, '<html/>', '\ufeff<svg/>']) {
      state.object = object;
      await expect(discardRefused(deps, TENANT, ID, 'mynd.png')).resolves.toBe('removed');
    }
    state.calls = [];
    for (const object of [[0xff, 0xd8, 0xff, 0xe0], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [...'RIFF0000WEBP'].map((c) => c.charCodeAt(0)), [...'%PDF-1.7'].map((c) => c.charCodeAt(0))]) {
      state.object = Uint8Array.from(object);
      await expect(discardRefused(deps, TENANT, ID, 'mynd.png')).resolves.toBe('kept');
    }
    expect(removals()).toEqual([]);
  });

  it('never touches a file of the library, and makes no secret-key client for one', async () => {
    state.registered = { id: ID };
    await expect(discardRefused(deps, TENANT, ID, 'merki.svg')).resolves.toBe('kept');
    state.registered = null;
    state.readError = { code: '500' };
    await expect(discardRefused(deps, TENANT, ID, 'merki.svg')).rejects.toThrow('asset_list: 500');
    expect(state.admins).toBe(0);
  });

  it('takes no name that could lead elsewhere', async () => {
    for (const name of ['../merki.svg', 'a/merki.svg', '..', '', 'thumb/480.webp', 'Merki.svg', 'merki.svg\n']) await expect(discardRefused(deps, TENANT, ID, name)).resolves.toBe('kept');
    expect(state.calls).toEqual([]);
  });

  it('says when Storage did not remove it', async () => {
    state.removeError = { message: 'down' };
    await expect(discardRefused(deps, TENANT, ID, 'merki.svg')).rejects.toThrow('media-private remove: down');
    state.object = null;
    await expect(discardRefused(deps, TENANT, ID, 'merki.svg')).resolves.toBe('kept');
  });
});
