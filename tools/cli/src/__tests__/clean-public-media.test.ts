import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { publicImage } from '../../../../apps/cms/src/lib/public-image.ts';
import { runCli } from '../cli.ts';
import { RELEASE_AGE_MS } from '../clean-public-media.ts';

// Test values only: no real project or key.
const REF = 'abcdefghij0123456789';
const ORIGIN = `https://${REF}.supabase.co`;
const KEY = 'sb_secret_TESTONLYkey-0123456789_abc.def';
const ENV = [`NEXT_PUBLIC_SUPABASE_URL=${ORIGIN}`, `SUPABASE_SECRET_KEY=${KEY}`, ''].join('\n');
const ARGS = ['clean-public-media', '--tenant', 'prufa', '--expect-ref', REF, '--env-file=/test/.env'];
const APPLY = [...ARGS, '--apply', 'yes'];
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const file = (n: number) => `prufa/${id(n)}/mynd.jpg`;

const picture = (n: number) => sharp({ create: { width: 20 + n, height: 10, channels: 3, background: '#c87828' } });
const dirty = async (n: number) => new Uint8Array(await picture(n).withExif({ IFD0: { Artist: 'leyndarmál' } }).jpeg().toBuffer());
const DIRTY = await Promise.all([0, 1, 2, 3, 4, 5].map(dirty));
const pixels = async (b: Uint8Array) => createHash('sha256').update(await sharp(b).raw().toBuffer()).digest('hex');

type Stored = { bytes: Uint8Array; type: string; cacheControl: string };

/** Supabase Storage as the command sees it, and the release the tenant's pointer names. */
function hub(named: number[], files: Record<string, Uint8Array>) {
  const objects = new Map<string, Stored>(Object.entries(files).map(([path, bytes]) => [path, { bytes, type: 'image/jpeg', cacheControl: 'no-cache' }]));
  const state = { release: 7, named, extra: [] as string[], clock: 0, writes: [] as Array<{ path: string; headers: Record<string, string> }>, releaseReads: 0, onRead: (_path: string) => {}, refuse: (_path: string) => false };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const fetch = async (url: string, init: RequestInit) => {
    const u = new URL(url);
    expect(u.origin).toBe(ORIGIN);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    const path = decodeURIComponent(u.pathname);
    if (path === '/storage/v1/object/list/media-public') {
      const { prefix, offset, limit } = JSON.parse(init.body as string) as { prefix: string; offset: number; limit: number };
      const children = new Map<string, unknown>();
      for (const [name, o] of objects) {
        if (!name.startsWith(prefix)) continue;
        const [first, ...rest] = name.slice(prefix.length).split('/');
        children.set(first!, rest.length ? { name: first, id: null, metadata: null } : { name: first, id: 'x', metadata: { mimetype: o.type, size: o.bytes.length, cacheControl: o.cacheControl } });
      }
      return json(200, [...children].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, entry]) => entry).slice(offset, offset + limit));
    }
    if (path === '/storage/v1/object/authenticated/delivery/prufa/current.json') {
      state.releaseReads++;
      return json(200, { tenant: 'prufa', release: state.release });
    }
    if (path === `/storage/v1/object/authenticated/delivery/prufa/releases/${state.release}.json`) {
      const url = (path: string) => `${ORIGIN}/storage/v1/object/public/media-public/${path}`;
      // Odd ones stand in rich text, even ones in an image field: the two places a build puts an image.
      const shown = (n: number) => (n % 2 ? { body: { type: 'doc', content: [{ type: 'image', attrs: { src: url(file(n)), alt: '' } }] } } : { image: { id: id(n), url: url(file(n)), mime: 'image/jpeg' } });
      const entries = { news: [...state.named.map((n) => ({ data: shown(n) })), { data: state.extra.map((path) => ({ href: url(path) })) }] };
      return json(200, { tenant: 'prufa', release: state.release, entries });
    }
    const read = path.match(/^\/storage\/v1\/object\/authenticated\/media-public\/(.+)$/)?.[1];
    if (read && init.method === 'GET') {
      expect(u.searchParams.get('cacheNonce')).toMatch(/^[0-9a-f-]{36}$/);
      state.onRead(read);
      const o = objects.get(read);
      return o ? new Response(new Uint8Array(o.bytes), { status: 200 }) : json(404, { error: 'not_found', message: 'Object not found' });
    }
    const write = path.match(/^\/storage\/v1\/object\/media-public\/(.+)$/)?.[1];
    if (write && init.method === 'PUT') {
      if (state.refuse(write)) return json(503, { message: `no ${KEY}` });
      const headers = init.headers as Record<string, string>;
      state.writes.push({ path: write, headers });
      objects.set(write, { bytes: init.body as Uint8Array, type: headers['Content-Type']!, cacheControl: headers['cache-control']! });
      return json(200, {});
    }
    throw new Error(`unexpected ${init.method} ${path}`);
  };
  const run = async (args: string[] = APPLY, samePixels = async (a: Uint8Array, b: Uint8Array) => (await pixels(a)) === (await pixels(b))) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(args, { log: (l) => out.push(l), error: (l) => err.push(l), cleanPublicMedia: { fetch, readTextFile: async () => ENV, samePixels, now: () => state.clock } });
    return { code, out, err, text: [...out, ...err].join('\n') };
  };
  return { objects, state, run };
}

const files = (...numbers: number[]) => Object.fromEntries(numbers.map((n) => [file(n), DIRTY[n]!]));

describe('clean-public-media', () => {
  it('writes nothing without --apply, and says what it would do', async () => {
    const h = hub([0, 1], files(0, 1));
    const r = await h.run(ARGS);
    expect(r.code).toBe(0);
    expect(h.state.writes).toEqual([]);
    expect(r.out[0]).toBe(`target: ${REF}.supabase.co (dry run)`);
    expect(r.out.filter((l) => l.startsWith('would clean'))).toHaveLength(2);
    expect(r.out.at(-1)).toBe('nothing was written; --apply yes replaces them');
  });

  it('replaces each file at its own address with the same picture, keeping its type and cache setting', async () => {
    const h = hub([0, 1], files(0, 1));
    const r = await h.run();
    expect(r.code).toBe(0);
    expect(h.state.writes.map((w) => [w.path, w.headers['Content-Type'], w.headers['cache-control']])).toEqual([0, 1].map((n) => [file(n), 'image/jpeg', 'no-cache']));
    for (const n of [0, 1]) {
      const { bytes } = h.objects.get(file(n))!;
      expect(bytes).toEqual(publicImage(DIRTY[n]!));
      expect(Buffer.from(bytes).includes('leyndarm')).toBe(false);
      expect(await pixels(bytes)).toBe(await pixels(DIRTY[n]!));
    }
    expect(r.out.at(-1)).toBe('prufa: 0 already clean, 2 cleaned, 0 outside the release, 0 left alone');
    expect(r.text).not.toContain(KEY);
  });

  it('is safe to stop and run again: what is clean is left alone, what is not is finished', async () => {
    const h = hub([0, 1, 2], files(0, 1, 2));
    h.state.refuse = (path) => path === file(1);
    const first = await h.run();
    expect(first.code).toBe(1);
    expect(first.err).toEqual([`LEFT ALONE ${file(1)}: FAILED: replacing ${file(1)}: HTTP 503 no [redacted]`]);

    h.state.refuse = () => false;
    const second = await h.run();
    expect(second.code).toBe(0);
    expect(second.out.at(-1)).toBe('prufa: 2 already clean, 1 cleaned, 0 outside the release, 0 left alone');
    const third = await h.run();
    expect(third.out.at(-1)).toBe('prufa: 3 already clean, 0 cleaned, 0 outside the release, 0 left alone');
    expect(h.state.writes).toHaveLength(3);
  });

  it('never writes a file the current release does not name: it inspects and reports it', async () => {
    const h = hub([0], { ...files(0, 1), [file(2)]: publicImage(DIRTY[2]!), 'prufa/.emptyFolderPlaceholder': new Uint8Array() });
    const r = await h.run();
    expect(r.code).toBe(0);
    expect(h.state.writes.map((w) => w.path)).toEqual([file(0)]);
    expect(r.out.filter((l) => l.startsWith('outside'))).toEqual([
      'outside the release prufa/.emptyFolderPlaceholder: 0 bytes, not an image',
      `outside the release ${file(1)}: holds metadata`,
      `outside the release ${file(2)}: clean`,
    ]);
  });

  // Storage's update creates an object that is gone. A file withdrawn meanwhile must not come back.
  it('reads the release again once it is no longer recent, and leaves a file withdrawn since', async () => {
    const h = hub([0, 1], files(0, 1));
    h.state.onRead = (path) => {
      if (path !== file(1)) return;
      h.state.clock += RELEASE_AGE_MS + 1;
      h.state.release = 8;
      h.state.named = [0];
      h.state.onRead = () => {};
    };
    const r = await h.run();
    expect(h.state.releaseReads).toBe(2);
    expect(h.state.writes.map((w) => w.path)).toEqual([file(0)]);
    expect(r.out).toContain(`outside the release ${file(1)}: holds metadata`);
  });

  // A link is an address an editor typed. Nothing keeps the file it names, so it could be deleted meanwhile.
  it('does not take a link to a file for the release’s own use of it, nor stop at an address it can’t read', async () => {
    const h = hub([0], files(0, 1));
    h.state.extra = [file(1), '%E0%A4%A/x/y.jpg'];
    const r = await h.run();
    expect(r.code).toBe(0);
    expect(h.state.writes.map((w) => w.path)).toEqual([file(0)]);
    expect(r.out).toContain(`outside the release ${file(1)}: holds metadata`);
  });

  it('goes on to the next file when one can’t be compared', async () => {
    const h = hub([0, 1], files(0, 1));
    let first = true;
    const r = await h.run(APPLY, async () => {
      if (first) {
        first = false;
        throw new RangeError('pixels');
      }
      return true;
    });
    expect(r.code).toBe(1);
    expect(r.err).toEqual([`LEFT ALONE ${file(0)}: could not be compared (RangeError)`]);
    expect(h.state.writes.map((w) => w.path)).toEqual([file(1)]);
  });

  it('does not write on an answer about the release that has grown old', async () => {
    const h = hub([0], files(0));
    const r = await h.run(APPLY, async () => {
      h.state.clock += RELEASE_AGE_MS * 2 + 1;
      return true;
    });
    expect(r.code).toBe(1);
    expect(h.state.writes).toEqual([]);
  });

  it('leaves a file whose picture would change, that is not an image, that is gone, or has another type', async () => {
    const h = hub([0, 1, 2, 3], { ...files(0, 1, 3), [file(2)]: new TextEncoder().encode('ekki mynd') });
    h.objects.get(file(1))!.type = 'application/octet-stream';
    h.state.onRead = (path) => void (path === file(3) && h.objects.delete(file(3)));
    const r = await h.run(APPLY, async () => false);
    expect(r.code).toBe(1);
    expect(h.state.writes).toEqual([]);
    expect(r.err).toEqual([
      `LEFT ALONE ${file(0)}: its picture would change`,
      `LEFT ALONE ${file(1)}: stored as "application/octet-stream"`,
      `LEFT ALONE ${file(2)}: not a JPEG, PNG or WebP`,
      `LEFT ALONE ${file(3)}: FAILED: reading ${file(3)}: HTTP 404 Object not found`,
    ]);
  });

  it('reads every page of a long listing', async () => {
    const many = Object.fromEntries(Array.from({ length: 230 }, (_, n) => [file(n), publicImage(DIRTY[0]!)]));
    const r = await hub(Array.from({ length: 230 }, (_, n) => n), many).run();
    expect(r.out.at(-1)).toBe('prufa: 230 already clean, 0 cleaned, 0 outside the release, 0 left alone');
  });

  it('stops before reading any file when the pointer is another tenant’s, or an argument is wrong', async () => {
    const h = hub([0], files(0));
    expect((await h.run([...ARGS, '--apply', 'no'])).code).toBe(2);
    expect((await h.run(['clean-public-media', '--expect-ref', REF])).code).toBe(2);
    expect((await h.run(ARGS.map((a) => (a === 'prufa' ? '../prufa' : a)))).code).toBe(2);
  });
});
