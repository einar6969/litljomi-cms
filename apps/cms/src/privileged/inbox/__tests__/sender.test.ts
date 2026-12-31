// The sender's three routes with a fake client (architecture §8.1; decision 120): what a request must be, the one answer of
// every link that isn't open, and what each says. What makes a link open or not is the database's
// (158_photo_request.test.sql), and the whole path with real files is photo-request.integration.test.ts.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHOTO_MAX_BYTES } from '@/lib/photo-request';
import type { SupabaseClient } from '@/lib/supabase/types';
import { judgePlace, WAITING_TO_JUDGE } from '../judging';
import { handleRequestArrived, handleRequestOpen, handleRequestPlace, type SenderDeps } from '../sender';

const KEY = 'k'.repeat(43);
const HASH = createHash('sha256').update(KEY).digest('hex');
const OWN = 'https://cms.example';
const PLACE = '3e8a7f4b-5c6d-4e7f-9a0b-2c3d4e5f6a7b';
const PATH = `00000000-0000-4000-8000-00000000a002/0b5d4c1e-2f3a-4b5c-8d7e-9f0a1b2c3d4e/${PLACE}`;
const INFO = { workspace: 'Sýnishorn', asked: 'Myndir', last_day: '2027-01-20', shape: null, min_width: null, min_height: null, places_left: 40 };
const JPEG = new Uint8Array(await sharp({ create: { width: 8, height: 6, channels: 3, background: '#c87828' } }).jpeg().toBuffer());

let answers: Record<string, unknown>;
let failing: string | null;
let file: Uint8Array | null;
let removeError: { name: string } | null;
let calls: [string, unknown][];
let made: number;
/** Downloads open at this moment and the most there have been; `held` keeps each open until it resolves. */
let open_: { now: number; most: number };
let held: Promise<void>;
let signals: (AbortSignal | undefined)[];
const deps = (): SenderDeps => {
  made += 1;
  const rpc = async (fn: string, args: unknown) => {
    calls.push([fn, args]);
    return failing === fn ? { data: null, error: { code: 'XX000', message: 'Jóna is in this message' }, status: 500 } : { data: answers[fn] ?? null, error: null };
  };
  const from = (bucket: string) => ({
    createSignedUploadUrl: async (path: string, options: unknown) => (calls.push(['sign', { bucket, path, options }]), { data: { signedUrl: 'https://storage.example/put?token=t', token: 't', path }, error: null }),
    download: async (path: string, _options: unknown, fetching?: { signal?: AbortSignal }) => {
      calls.push(['download', { bucket, path }]);
      signals.push(fetching?.signal);
      open_.now += 1;
      open_.most = Math.max(open_.most, open_.now);
      await held;
      open_.now -= 1;
      return file ? { data: new Blob([Uint8Array.from(file)]), error: null } : { data: null, error: { name: 'StorageApiError' } };
    },
    remove: async (paths: string[]) => (calls.push(['remove', { bucket, paths }]), { data: [], error: removeError }),
  });
  return { admin: { rpc, storage: { from } } as unknown as SupabaseClient };
};
const post = (body: unknown, headers: Record<string, string | null> = {}) => {
  const all: Record<string, string | null> = { origin: OWN, 'content-type': 'application/json', ...headers };
  return new Request(`${OWN}/api/photo-request/x`, { method: 'POST', headers: Object.fromEntries(Object.entries(all).filter((h): h is [string, string] => h[1] !== null)), body: typeof body === 'string' ? body : JSON.stringify(body) });
};
const said = async (res: Response) => ({ status: res.status, body: await res.json() });
const FILE = { name: 'IMG_1.jpg', type: 'image/jpeg', size: 1000 };
const placing = (o: Record<string, unknown> = {}) => ({ key: KEY, name: 'Jóna', file: FILE, ...o });
const open = async (body: unknown = { key: KEY }) => said(await handleRequestOpen(post(body), deps));
const place = async (body: unknown = placing()) => said(await handleRequestPlace(post(body), deps));
const arrived = async (body: unknown = { key: KEY, place: PLACE }) => said(await handleRequestArrived(post(body), deps));
const ENDED = { status: 404, body: { error: 'ended' } };

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  answers = {
    worker_photo_request: INFO,
    worker_reserve_photo_place: { result: 'reserved', place: PLACE, path: PATH },
    worker_claim_photo_judging: { result: 'claimed', claim: 1, path: PATH },
    worker_record_photo_verdict: 'waiting',
  };
  failing = null;
  open_ = { now: 0, most: 0 };
  held = Promise.resolve();
  signals = [];
  file = JPEG;
  removeError = null;
  calls = [];
  made = 0;
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('what every request must be', () => {
  const all: [(req: Request, d: () => SenderDeps) => Promise<Response>, unknown][] = [[handleRequestOpen, { key: KEY }], [handleRequestPlace, placing()], [handleRequestArrived, { key: KEY, place: PLACE }]];
  it.each([
    ['another origin', { origin: 'https://evil.example' }, 403],
    ['no origin', { origin: null }, 403],
    ['the origin of a sandboxed page', { origin: 'null' }, 403],
    ['a form', { 'content-type': 'application/x-www-form-urlencoded' }, 400],
    ['a form that sends JSON as plain text', { 'content-type': 'text/plain' }, 400],
  ])('refuses %s, before the database is asked', async (_name, headers, status) => {
    for (const [handler, body] of all) expect((await handler(post(body, headers as Record<string, string | null>), deps)).status).toBe(status);
    expect(made).toBe(0);
  });
  it('refuses what is no JSON, what is too long, and anything beside what is asked for', async () => {
    for (const [handler, body] of all) {
      for (const bad of ['{', {}, { ...(body as object), tenant: 'demo' }, { ...(body as object), key: 'k'.repeat(40_000) }]) expect((await handler(post(bad), deps)).status).toBe(400);
    }
    expect(made).toBe(0);
  });
  it('is never cached, sends no referrer and is in no search', async () => {
    for (const [handler, body] of all) {
      const { headers } = await handler(post(body), deps);
      expect([headers.get('cache-control'), headers.get('referrer-policy'), headers.get('x-robots-tag')]).toEqual(['private, no-store', 'no-referrer', 'noindex, nofollow']);
    }
  });
  it.each(['app/api/photo-request/open/route.ts', 'app/api/photo-request/place/route.ts', 'app/api/photo-request/arrived/route.ts'])('%s answers a POST alone, and reads no session', (route) => {
    const code = readFileSync(fileURLToPath(new URL(`../../../${route}`, import.meta.url)), 'utf8');
    expect(code.match(/export (?:async )?(?:function|const) (\w+)/g)).toEqual(['export const dynamic', 'export function POST']);
    expect(code).not.toMatch(/cookies|createEditorClient/);
  });
});

it('a link that is not open has one answer, whatever is asked of it, and so has a key of another shape', async () => {
  Object.assign(answers, { worker_photo_request: null, worker_reserve_photo_place: { result: 'closed' }, worker_claim_photo_judging: { result: 'closed' } });
  for (const key of [KEY, 'x']) {
    for (const one of [await open({ key }), await place(placing({ key })), await place(placing({ key, place: PLACE })), await arrived({ key, place: PLACE })]) expect(one).toEqual(ENDED);
  }
  expect(calls.map(([fn]) => fn)).not.toContain('sign');
});

it('says what is asked, by the hash of the key', async () => {
  expect(await open()).toEqual({ status: 200, body: INFO });
  expect(calls).toEqual([['worker_photo_request', { p_key_hash: HASH }]]);
});

describe('a place', () => {
  it('is reserved first, and its address is for its path alone, never over a file', async () => {
    expect(await place()).toEqual({ status: 200, body: { place: PLACE, url: 'https://storage.example/put?token=t' } });
    expect(calls).toEqual([
      ['worker_reserve_photo_place', { p_key_hash: HASH, p_place_id: null, p_sender_name: 'Jóna', p_file_name: 'IMG_1.jpg' }],
      ['sign', { bucket: 'media-inbox', path: PATH, options: { upsert: false } }],
    ]);
  });
  it('can be given another address', async () => {
    await place(placing({ place: PLACE }));
    expect(calls[0]![1]).toMatchObject({ p_place_id: PLACE });
  });
  it('whose file has come gets none', async () => {
    answers.worker_reserve_photo_place = { result: 'there', place: PLACE };
    expect(await place(placing({ place: PLACE }))).toEqual({ status: 200, body: { place: PLACE, url: null } });
    expect(calls).toHaveLength(1);
  });
  it.each(['full', 'gone'])('says that it is %s', async (result) => {
    answers.worker_reserve_photo_place = { result };
    expect(await place()).toEqual({ status: 409, body: { error: result } });
  });
  it('is not used up by a file that says itself that it can not be taken', async () => {
    for (const type of ['image/heic', 'image/svg+xml', 'application/pdf', '']) expect(await place(placing({ file: { ...FILE, type } }))).toEqual({ status: 422, body: { error: 'type' } });
    for (const size of [0, PHOTO_MAX_BYTES + 1]) expect(await place(placing({ file: { ...FILE, size } }))).toEqual({ status: 422, body: { error: 'size' } });
    expect((await place(placing({ file: { ...FILE, size: PHOTO_MAX_BYTES } }))).status).toBe(200);
    expect(calls.filter(([fn]) => fn === 'worker_reserve_photo_place')).toHaveLength(1);
  });
  it.each([
    ['C:\\myndir\\IMG 1.jpg', 'IMG 1.jpg'],
    ['../../etc/passwd', 'passwd'],
    ['mynd\u202Egpj.exe\n', 'myndgpj.exe'],
    ['\u200B', null],
    ['', null],
    ['ö'.repeat(300), 'ö'.repeat(200)],
  ])('keeps of the name %j the last part, as one line', async (name, kept) => {
    await place(placing({ file: { ...FILE, name } }));
    expect(calls[0]![1]).toMatchObject({ p_file_name: kept });
  });
  it('asks for a name that shows', async () => {
    for (const name of ['', '  ', '\u200B', 'x'.repeat(81)]) expect((await place(placing({ name }))).status).toBe(400);
    await place(placing({ name: ' Jóna \n Jóns\u0000 ' }));
    expect(calls[0]![1]).toMatchObject({ p_sender_name: 'Jóna Jóns' });
  });
});

/** What the judging asked after the link was found open, which every arrival asks first. */
const judging = () => calls.filter(([fn]) => fn !== 'worker_photo_request');

describe('a file that has arrived', () => {
  it('asks first whether the link is open, by the hash of the key, and joins no line when it is not', async () => {
    answers.worker_photo_request = null;
    expect(await arrived()).toEqual(ENDED);
    expect(calls).toEqual([['worker_photo_request', { p_key_hash: HASH }]]);
  });
  it('is fetched once, judged by its bytes and let in', async () => {
    expect(await arrived()).toEqual({ status: 200, body: { result: 'received' } });
    expect(judging()).toEqual([
      ['worker_claim_photo_judging', { p_place_id: PLACE, p_key_hash: HASH }],
      ['download', { bucket: 'media-inbox', path: PATH }],
      ['worker_record_photo_verdict', { p_place_id: PLACE, p_claim: 1, p_mime: 'image/jpeg', p_bytes: JPEG.byteLength, p_width: 8, p_height: 6, p_sha256: createHash('sha256').update(JPEG).digest('hex') }],
    ]);
  });
  it('is refused when it is something else: settled first, deleted after, and the person told why', async () => {
    file = new TextEncoder().encode('<!doctype html>');
    answers.worker_record_photo_verdict = 'refused';
    expect(await arrived()).toEqual({ status: 200, body: { result: 'refused', reason: 'type' } });
    expect(judging().slice(2)).toEqual([
      ['worker_record_photo_verdict', { p_place_id: PLACE, p_claim: 1, p_mime: null, p_bytes: null, p_width: null, p_height: null, p_sha256: null }],
      ['remove', { bucket: 'media-inbox', paths: [PATH] }],
    ]);
  });
  it('stays refused when it could not be deleted, which the sweep does', async () => {
    file = new Uint8Array([1]);
    answers.worker_record_photo_verdict = 'refused';
    removeError = { name: 'StorageApiError' };
    expect(await arrived()).toMatchObject({ status: 200, body: { result: 'refused' } });
  });
  it('that can not be fetched is left for the next', async () => {
    file = null;
    expect(await arrived()).toEqual({ status: 200, body: { result: 'pending' } });
    expect(judging().map(([fn]) => fn)).toEqual(['worker_claim_photo_judging', 'download']);
  });
  it('whose claim ran out meanwhile is deleted by nobody here', async () => {
    file = new Uint8Array([1]);
    answers.worker_record_photo_verdict = 'late';
    expect(await arrived()).toEqual({ status: 200, body: { result: 'pending' } });
    expect(judging().map(([fn]) => fn)).not.toContain('remove');
  });
  it('whose request ended while it was read is told what any link that is not open is told', async () => {
    answers.worker_record_photo_verdict = 'ended';
    expect(await arrived()).toEqual(ENDED);
    expect(judging().map(([fn]) => fn)).not.toContain('remove');
  });
  it.each([
    ['busy', { result: 'pending' }],
    ['missing', { result: 'missing' }],
    ['received', { result: 'received' }],
    ['refused', { result: 'refused', reason: null }],
    ['gone', { result: 'gone' }],
  ])('is not fetched when the database says %s', async (result, body) => {
    answers.worker_claim_photo_judging = { result };
    expect(await arrived()).toEqual({ status: 200, body });
    expect(judging()).toHaveLength(1);
  });
});

describe('many files said to have arrived together', () => {
  it('are fetched one at a time on an instance, each with a limit on its time, and each is judged', async () => {
    let letGo!: () => void;
    held = new Promise((resolve) => (letGo = resolve));
    const all = Array.from({ length: WAITING_TO_JUDGE + 1 }, () => arrived());
    await vi.waitFor(() => expect(open_.now).toBe(1));
    // The turn comes before the claim: those that wait have asked the database for nothing yet.
    expect(judging().map(([fn]) => fn)).toEqual(['worker_claim_photo_judging', 'download']);
    letGo();
    for (const answer of await Promise.all(all)) expect(answer).toEqual({ status: 200, body: { result: 'received' } });
    expect(open_.most).toBe(1);
    expect(calls.filter(([fn]) => fn === 'download')).toHaveLength(WAITING_TO_JUDGE + 1);
    expect(signals.every((signal) => signal instanceof AbortSignal)).toBe(true);
  });
  it('beyond those that may wait are told that it is looked at soon, with nothing claimed or fetched, whatever the key', async () => {
    let letGo!: () => void;
    held = new Promise((resolve) => (letGo = resolve));
    const first = Array.from({ length: WAITING_TO_JUDGE + 1 }, () => arrived());
    await vi.waitFor(() => expect(open_.now).toBe(1));
    const before = judging().length;
    expect(await arrived()).toEqual({ status: 200, body: { result: 'pending' } });
    expect(judging()).toHaveLength(before);
    // A key that opens nothing is told so at once, and joins no line.
    answers.worker_photo_request = null;
    expect(await arrived({ key: 'x'.repeat(43), place: PLACE })).toEqual(ENDED);
    answers.worker_photo_request = INFO;
    expect(judging()).toHaveLength(before);
    letGo();
    await Promise.all(first);
    // And the turn is free again afterwards.
    expect(await arrived()).toEqual({ status: 200, body: { result: 'received' } });
  });
  it('the sweep waits its turn however long the line is, and its file is judged', async () => {
    let letGo!: () => void;
    held = new Promise((resolve) => (letGo = resolve));
    const first = Array.from({ length: WAITING_TO_JUDGE + 1 }, () => arrived());
    await vi.waitFor(() => expect(open_.now).toBe(1));
    // The line is full: a page's arrival is told that it is looked at soon, and the sweep's still joins it.
    expect(await arrived()).toEqual({ status: 200, body: { result: 'pending' } });
    const sweeps = judgePlace(deps().admin, PLACE, null);
    letGo();
    await Promise.all(first);
    expect(await sweeps).toEqual({ result: 'received' });
    expect(calls.at(-3)).toEqual(['worker_claim_photo_judging', { p_place_id: PLACE, p_key_hash: null }]);
  });
  it('a fetch that fails gives the turn to the next', async () => {
    file = null;
    expect(await arrived()).toEqual({ status: 200, body: { result: 'pending' } });
    file = JPEG;
    expect(await arrived()).toEqual({ status: 200, body: { result: 'received' } });
  });
});

it('a failure says nothing of it, and neither a name nor the key is logged', async () => {
  for (const [fn, act] of [['worker_photo_request', open], ['worker_reserve_photo_place', place], ['worker_claim_photo_judging', arrived]] as const) {
    failing = fn;
    expect(await act()).toEqual({ status: 500, body: { error: 'error' } });
  }
  expect(logged).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(logged.mock.calls)).not.toMatch(new RegExp(`Jóna|${KEY}|${HASH}`));
});
