// The editor's side of the photo request with fake clients (architecture §5.6, §8.1; decision 120): that the database is asked
// with the editor's session before the secret key is made, what each client is used for, and how a taking ends when a step of
// it fails. With real files and two editors: photo-request.integration.test.ts.
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';

const registered = vi.hoisted(() => ({ answer: {} as unknown, calls: [] as unknown[][] }));
vi.mock('@/editor/server/register-original', () => ({
  registerOriginal: async (_client: unknown, ...args: unknown[]) => {
    registered.calls.push(args);
    if (registered.answer instanceof Error) throw registered.answer;
    return registered.answer;
  },
}));
const { declinePhoto, takePhoto, trayAddresses, TRAY_SECONDS } = await import('../tray');

const TENANT: MyTenant = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'demo', name: 'Demo', status: 'active' };
const PLACE = '00000000-0000-4000-8000-0000000000a1';
const REQUEST = '00000000-0000-4000-8000-0000000000c1';
const PATH = `${TENANT.id}/${REQUEST}/${PLACE}`;
const JPEG = new Uint8Array(await sharp({ create: { width: 8, height: 6, channels: 3, background: '#c87828' } }).jpeg().toBuffer());

type Reply = { data?: unknown; error?: { code?: string; message?: string } | null; status?: number };
let rpcs: Record<string, Reply | ((args: Record<string, unknown>) => Reply)>;
let waiting: Reply;
let object: Uint8Array | null;
let calls: [string, string, unknown][];
let secrets: number;

const editor = {
  rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push(['editor', fn, args]);
    const reply = rpcs[fn] ?? {};
    return { data: null, error: null, status: 200, ...(typeof reply === 'function' ? reply(args) : reply) };
  },
  from: (view: string) => {
    const filters: unknown[] = [];
    const chain: Record<string, unknown> = { then: (done: (a: unknown) => unknown) => (calls.push(['editor', view, filters]), Promise.resolve({ data: [], error: null, ...waiting }).then(done)) };
    for (const step of ['select', 'eq', 'in']) chain[step] = (...args: unknown[]) => (filters.push([step, ...args]), chain);
    return chain;
  },
  storage: { from: (bucket: string) => ({ upload: async (path: string, _bytes: unknown, options: unknown) => (calls.push(['editor', 'upload', { bucket, path, options }]), { error: null }) }) },
} as unknown as SupabaseClient;
const admin = () => {
  secrets += 1;
  return {
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => (calls.push(['admin', 'download', { bucket, path }]), object ? { data: new Blob([Uint8Array.from(object)]), error: null } : { data: null, error: { name: 'x' } }),
        remove: async (paths: string[]) => (calls.push(['admin', 'remove', { bucket, paths }]), { data: [], error: null }),
        createSignedUrls: async (paths: string[], seconds: number) => (calls.push(['admin', 'sign', { bucket, paths, seconds }]), { data: paths.map((path) => ({ path, signedUrl: `https://s.example/${path}`, error: null })), error: null }),
      }),
    },
  } as unknown as SupabaseClient;
};
const deps = { editor, admin };
const did = () => calls.map(([who, what]) => `${who} ${what}`);

beforeEach(() => {
  rpcs = {
    feature_enabled: { data: true },
    claim_photo: { data: { result: 'claimed', claim: 3, path: PATH, file_name: 'Þak & hús.JPG', mime: 'image/jpeg', sha256: createHash('sha256').update(JPEG).digest('hex') } },
    finish_photo: { data: true },
    decline_photo: { data: { result: 'declined', path: PATH } },
  };
  waiting = { data: [{ id: PLACE, request_id: REQUEST }] };
  object = JPEG;
  calls = [];
  secrets = 0;
  registered.calls = [];
  registered.answer = { ok: true, assetId: PLACE, defaultAlt: 'Hús', scanned: false };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('the addresses of the pictures', () => {
  it('are for the places that wait in this tenant, as the editor\'s own session sees them, for five minutes', async () => {
    const other = '00000000-0000-4000-8000-0000000000a2';
    expect(await trayAddresses(deps, TENANT, [PLACE, other])).toEqual({ ok: true, urls: { [PLACE]: `https://s.example/${PATH}` } });
    expect(TRAY_SECONDS).toBe(300);
    expect(calls).toEqual([
      ['editor', 'feature_enabled', { p_feature: 'photo_request', p_tenant_id: TENANT.id }],
      ['editor', 'photo_inbox_list', [['select', 'id, request_id'], ['eq', 'tenant_id', TENANT.id], ['in', 'id', [PLACE, other]]]],
      ['admin', 'sign', { bucket: 'media-inbox', paths: [PATH], seconds: 300 }],
    ]);
  });
  it('are not made, nor the secret key, when none waits, the switch is off or the session is over', async () => {
    waiting = { data: [] };
    expect(await trayAddresses(deps, TENANT, [PLACE])).toEqual({ ok: true, urls: {} });
    waiting = { error: { code: 'PGRST301' }, status: 401 };
    expect(await trayAddresses(deps, TENANT, [PLACE])).toEqual({ ok: false, code: 'auth' });
    rpcs.feature_enabled = { data: false };
    expect(await trayAddresses(deps, TENANT, [PLACE])).toEqual({ ok: false, code: 'off' });
    expect(secrets).toBe(0);
  });
});

describe('taking', () => {
  const finishes = () => calls.filter(([, fn]) => fn === 'finish_photo').map(([, , args]) => args);
  it('claims, reads, writes with the editor\'s session, registers, settles, and deletes last', async () => {
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: true, assetId: PLACE, defaultAlt: 'Hús' });
    expect(did()).toEqual(['editor claim_photo', 'admin download', 'editor upload', 'editor finish_photo', 'admin remove']);
    const path = `${TENANT.id}/${PLACE}/thak-hus.jpg`;
    expect(calls[2]![2]).toEqual({ bucket: 'media-private', path, options: { contentType: 'image/jpeg', upsert: false } });
    expect(registered.calls).toEqual([[TENANT, { assetId: PLACE, path, filename: 'thak-hus.jpg', name: 'Þak & hús.JPG' }]]);
    expect(finishes()).toEqual([{ p_place_id: PLACE, p_claim: 3, p_taken: true }]);
  });
  it.each([
    [{ data: { result: 'busy' } }, { ok: false, code: 'busy' }],
    [{ data: { result: 'gone' } }, { ok: false, code: 'gone' }],
    [{ data: { result: 'taken' } }, { ok: true, assetId: PLACE, defaultAlt: null }],
    [{ error: { code: 'P0001', message: 'feature_off' } }, { ok: false, code: 'off' }],
    [{ error: { code: 'P0001', message: 'tenant_inactive' } }, { ok: false, code: 'off' }],
    [{ error: { code: 'P0001', message: 'not_found' } }, { ok: false, code: 'gone' }],
    [{ error: { code: 'PGRST301' }, status: 401 }, { ok: false, code: 'auth' }],
    [{ error: { code: '57014' }, status: 500 }, { ok: false, code: 'error' }],
  ])('reaches no file when the claim answers %j', async (reply, answer) => {
    rpcs.claim_photo = reply as Reply;
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual(answer);
    expect(did()).toEqual(['editor claim_photo']);
    expect(secrets).toBe(0);
  });
  it('gives the place back when the file can not be read, is another than was judged, or is refused by the library', async () => {
    const back = { p_place_id: PLACE, p_claim: 3, p_taken: false };
    object = null;
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: false, code: 'error' });
    object = new Uint8Array([1]);
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: false, code: 'unusable' });
    expect(did()).not.toContain('editor upload');
    object = JPEG;
    registered.answer = { ok: false, code: 'type' };
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: false, code: 'unusable' });
    registered.answer = new Error('down');
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: false, code: 'error' });
    expect(finishes()).toEqual([back, back, back, back]);
    expect(did()).not.toContain('admin remove');
  });
  it('is finished when the library has the file already, and not when it hasn\'t', async () => {
    registered.answer = { ok: false, code: 'error' };
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: true, assetId: PLACE, defaultAlt: null });
    calls = [];
    rpcs.finish_photo = (args) => (args.p_taken ? { error: { code: 'P0001', message: 'not_in_library' } } : { data: true });
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: false, code: 'error' });
    expect(finishes().map((args) => (args as { p_taken: boolean }).p_taken)).toEqual([true, false]);
    expect(did()).not.toContain('admin remove');
  });
  it('whose claim was another\'s by the time it settled deletes nothing and does not say that it was taken', async () => {
    rpcs.finish_photo = { data: false };
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: false, code: 'busy' });
    expect(did()).not.toContain('admin remove');
  });
  it('that has gone on for so long that its claim may be another\'s puts nothing in the library', async () => {
    const start = Date.now();
    vi.spyOn(Date, 'now').mockReturnValueOnce(start).mockReturnValue(start + 240_001);
    expect(await takePhoto(deps, TENANT, PLACE)).toEqual({ ok: false, code: 'error' });
    expect(registered.calls).toEqual([]);
  });
});

describe('declining', () => {
  it('settles, and then deletes the file', async () => {
    expect(await declinePhoto(deps, TENANT, PLACE)).toEqual({ ok: true, taken: false });
    expect(calls).toEqual([
      ['editor', 'decline_photo', { p_tenant_id: TENANT.id, p_place_id: PLACE }],
      ['admin', 'remove', { bucket: 'media-inbox', paths: [PATH] }],
    ]);
  });
  it('says that it was taken when the library had it', async () => {
    rpcs.decline_photo = { data: { result: 'taken', path: PATH } };
    expect(await declinePhoto(deps, TENANT, PLACE)).toEqual({ ok: true, taken: true });
  });
  it.each(['busy', 'gone'])('deletes nothing when it is %s', async (result) => {
    rpcs.decline_photo = { data: { result } };
    expect(await declinePhoto(deps, TENANT, PLACE)).toEqual({ ok: false, code: result });
    expect(secrets).toBe(0);
  });
});
