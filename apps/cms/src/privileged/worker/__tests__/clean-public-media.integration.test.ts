// `clean-public-media` against the local stack's real Storage (S35): what its listing, its reads and
// its replacement really do. The files and the release that names them are written by hand under a
// folder of this test's own, so no tenant of another test is touched. The command's rules are
// proved against a fake in tools/cli; docs/operations.md section 11 is the procedure.
import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runCli } from '../../../../../../tools/cli/src/cli.ts';
import { publicUrl, secretClient } from '../../../../../../tests/integration/src/clients.ts';
import { env } from '../../../../../../tests/integration/src/env.ts';

const SLUG = `hreinsun-${randomUUID().slice(0, 8)}`;
const storage = secretClient().storage;
const named = `${SLUG}/${randomUUID()}/mynd.jpg`;
const modern = `${SLUG}/${randomUUID()}/mynd.webp`;
const outside = `${SLUG}/${randomUUID()}/gomul.jpg`;
const SECRET = 'leyndarmál 64.1466N';

const pixels = async (bytes: Uint8Array) => createHash('sha256').update(await sharp(bytes).raw().toBuffer()).digest('hex');
const picture = (format: 'jpeg' | 'webp') =>
  sharp({ create: { width: 64, height: 40, channels: 3, background: '#c87828' } }).withMetadata({ orientation: 6, exif: { IFD0: { Artist: SECRET }, IFD3: { GPSLatitudeRef: 'N' } } }).toFormat(format).toBuffer();

async function put(bucket: string, path: string, body: Uint8Array | string, contentType: string, cacheControl: string): Promise<void> {
  const { error } = await storage.from(bucket).upload(path, body, { contentType, upsert: true, headers: { 'cache-control': cacheControl } });
  if (error) throw error;
}
const stored = async (path: string) => {
  const res = await fetch(`${publicUrl('media-public', path)}?n=${randomUUID()}`);
  return { status: res.status, type: res.headers.get('content-type'), bytes: new Uint8Array(await res.arrayBuffer()) };
};
const cacheOf = async (path: string) => (await storage.from('media-public').info(path)).data?.cacheControl;

async function clean(...args: string[]) {
  const out: string[] = [];
  const code = await runCli(['clean-public-media', '--tenant', SLUG, '--local', '--env-file=/test/local.env', ...args], {
    log: (l) => out.push(l),
    cleanPublicMedia: {
      fetch: (url, init) => fetch(url, init),
      readTextFile: async () => `NEXT_PUBLIC_SUPABASE_URL=${env.apiUrl}\nSUPABASE_SECRET_KEY=${env.secretKey}\n`,
      samePixels: async (a, b) => (await pixels(a)) === (await pixels(b)),
      now: () => Date.now(),
    },
  });
  return { code, out };
}

let originals: Record<string, Uint8Array>;
beforeAll(async () => {
  originals = { [named]: await picture('jpeg'), [modern]: await picture('webp'), [outside]: await picture('jpeg') };
  await put('media-public', named, originals[named]!, 'image/jpeg', 'no-cache');
  await put('media-public', modern, originals[modern]!, 'image/webp', 'max-age=3600');
  await put('media-public', outside, originals[outside]!, 'image/jpeg', 'max-age=3600');
  const url = (path: string) => `${env.apiUrl}/storage/v1/object/public/media-public/${path}`;
  const entries = { news: [{ data: { image: { id: named.split('/')[1], url: url(named), mime: 'image/jpeg' }, body: { type: 'doc', content: [{ type: 'image', attrs: { src: url(modern) } }] }, more: { href: url(outside) } } }] };
  await put('delivery', `${SLUG}/releases/3.json`, JSON.stringify({ format: 1, tenant: SLUG, release: 3, entries }), 'application/json', 'max-age=30');
  await put('delivery', `${SLUG}/current.json`, JSON.stringify({ format: 1, tenant: SLUG, release: 3, bundle: 'releases/3.json' }), 'application/json', 'max-age=30');
});
afterAll(async () => {
  await storage.from('media-public').remove([named, modern, outside]);
  await storage.from('delivery').remove([`${SLUG}/current.json`, `${SLUG}/releases/3.json`]);
});

it('a dry run changes nothing; the run cleans the release’s files where they are; another run finds nothing', async () => {
  const dry = await clean();
  expect(dry.code).toBe(0);
  expect(dry.out.at(-2)).toBe(`${SLUG}: 0 already clean, 2 to clean, 1 outside the release, 0 left alone`);
  for (const path of [named, modern, outside]) expect((await stored(path)).bytes).toEqual(new Uint8Array(originals[path]!));

  const run = await clean('--apply', 'yes');
  expect(run.code).toBe(0);
  expect(run.out.at(-1)).toBe(`${SLUG}: 0 already clean, 2 cleaned, 1 outside the release, 0 left alone`);
  for (const path of [named, modern]) {
    const now = await stored(path);
    expect([now.status, now.type]).toEqual([200, path.endsWith('webp') ? 'image/webp' : 'image/jpeg']);
    expect(Buffer.from(now.bytes).includes('leyndarm')).toBe(false);
    expect((await sharp(now.bytes).metadata()).orientation).toBe(6);
    expect(await pixels(now.bytes)).toBe(await pixels(originals[path]!));
  }
  expect([await cacheOf(named), await cacheOf(modern)]).toEqual(['no-cache', 'max-age=3600']);
  expect((await stored(outside)).bytes).toEqual(new Uint8Array(originals[outside]!));

  expect((await clean('--apply', 'yes')).out.at(-1)).toBe(`${SLUG}: 2 already clean, 0 cleaned, 1 outside the release, 0 left alone`);
});

// Why the command writes only files the current release names.
it('Storage’s update brings a deleted object back', async () => {
  const path = `${SLUG}/${randomUUID()}/horfin.jpg`;
  expect((await stored(path)).status).toBe(400);
  const res = await fetch(`${env.apiUrl}/storage/v1/object/media-public/${path}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${env.secretKey}`, apikey: env.secretKey, 'content-type': 'image/jpeg' },
    body: new Uint8Array(originals[named]!),
  });
  expect(res.status).toBe(200);
  expect((await stored(path)).status).toBe(200);
  await storage.from('media-public').remove([path]);
});
