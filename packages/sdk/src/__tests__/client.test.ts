import { describe, expect, it, vi } from 'vitest';
import { createCmsClient, type Bundle, type BundleEntry, type Pointer } from '../index.ts';

const entry = (id: string, slug: string | null): BundleEntry => ({
  id, revisionId: 'r' + id, contentHash: 'h' + id, slug, title: null, sortAt: null,
  firstPublishedAt: '2026-01-01T00:00:00Z', lastPublishedAt: '2026-01-01T00:00:00Z', schemaVersion: 1, data: { n: id },
});
const bundle: Bundle = { format: 1, tenant: 't', release: 5, generatedAt: 'x', entries: { news: [entry('1', 'a'), entry('2', 'b')] } };
const pointer: Pointer = { format: 1, tenant: 't', release: 5, bundle: 'releases/5.json', generatedAt: 'x' };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

function setup(p: unknown = pointer, b: unknown = bundle) {
  const fetch = vi.fn(async (url: string | URL | Request) =>
    String(url).endsWith('current.json') ? json(p) : json(b),
  );
  const client = createCmsClient({ deliveryBaseUrl: 'https://cdn.example/delivery', tenant: 't', fetch: fetch as unknown as typeof globalThis.fetch });
  return { fetch, client };
}

describe('createCmsClient', () => {
  it('fetches the pointer with tag cms and revalidate 3600, then the bundle with force-cache', async () => {
    const { fetch, client } = setup();
    expect(await client.getBundle()).toEqual(bundle);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(1, 'https://cdn.example/delivery/t/current.json', { next: { tags: ['cms'], revalidate: 3600 }, signal: expect.any(AbortSignal) });
    expect(fetch).toHaveBeenNthCalledWith(2, 'https://cdn.example/delivery/t/releases/5.json', { cache: 'force-cache', signal: expect.any(AbortSignal) });
  });
  it('never uses no-store', async () => {
    const { fetch, client } = setup();
    await client.getEntries('news');
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [, init] of fetch.mock.calls as unknown as Array<[unknown, { cache?: string; next?: { revalidate?: number | false } }]>) {
      expect(init.cache).not.toBe('no-store');
      expect(init.next?.revalidate).not.toBe(0);
    }
  });
  it('tolerates a trailing slash on the base URL', async () => {
    const fetch = vi.fn(async (url: string | URL | Request) => (String(url).endsWith('current.json') ? json(pointer) : json(bundle)));
    const c = createCmsClient({ deliveryBaseUrl: 'https://cdn.example/d/', tenant: 't', fetch: fetch as unknown as typeof globalThis.fetch });
    await c.getBundle();
    expect(fetch.mock.calls[0]?.[0]).toBe('https://cdn.example/d/t/current.json');
  });
  it('getEntries and getEntry', async () => {
    const { client } = setup();
    expect((await client.getEntries('news')).map((e) => e.id)).toEqual(['1', '2']);
    expect(await client.getEntries('missing')).toEqual([]);
    expect((await client.getEntry('news', 'b'))?.id).toBe('2');
    expect(await client.getEntry('news', 'zz')).toBeNull();
  });
  it('throws on pointer format 2 and on bundle format 2', async () => {
    await expect(setup({ ...pointer, format: 2 }).client.getBundle()).rejects.toThrow(/format/);
    await expect(setup(pointer, { ...bundle, format: 2 }).client.getBundle()).rejects.toThrow(/format/);
  });
  it('throws on a failed response, a foreign tenant and an unexpected bundle path', async () => {
    const failing = createCmsClient({ deliveryBaseUrl: 'https://x', tenant: 't', fetch: (async () => json({}, 404)) as unknown as typeof fetch });
    await expect(failing.getBundle()).rejects.toThrow();
    await expect(setup({ ...pointer, tenant: 'other' }).client.getBundle()).rejects.toThrow(/tenant/);
    for (const b of ['../x.json', 'https://evil/x.json', '/releases/5.json', 'releases/5.json?x=1']) {
      await expect(setup({ ...pointer, bundle: b }).client.getBundle()).rejects.toThrow(/bundle/);
    }
  });
  it('throws when the bundle names another tenant or another release than the pointer', async () => {
    await expect(setup(pointer, { ...bundle, tenant: 'other' }).client.getBundle()).rejects.toThrow(/tenant/);
    await expect(setup(pointer, { ...bundle, release: 6 }).client.getBundle()).rejects.toThrow(/release/);
    await expect(setup(pointer, { ...bundle, release: undefined }).client.getBundle()).rejects.toThrow(/release/);
  });
  it('requires a safe-integer release in the pointer, and the bundle path of that release (Task 26 F4)', async () => {
    for (const release of [undefined, '5', 5.5, -1, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(setup({ ...pointer, release }, { ...bundle, release }).client.getBundle()).rejects.toThrow(/release/);
    }
    await expect(setup({ ...pointer, bundle: 'releases/4.json' }).client.getBundle()).rejects.toThrow(/bundle/);
  });
});

// 0.3.0 (docs-1.0:docs/plans/2026-12-03-publish-latency.md §4.3): with a Supabase Storage public base URL, the
// current release comes from the pointer's object row on the uncached origin route.
describe('createCmsClient: the origin route (0.3.0)', () => {
  const STORAGE = 'https://ref.supabase.co/storage/v1/object/public/delivery';
  let tenantSeq = 0;
  /** A fresh tenant per client, so the per-instance guard of one test never meets another's. */
  function originSetup(o: { row?: unknown; rowStatus?: number; rowThrows?: boolean; cdn?: unknown; b?: unknown; tenant?: string } = {}) {
    const tenant = o.tenant ?? `t${++tenantSeq}`;
    const p = { ...pointer, tenant };
    const fetch = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('/object/info/public/')) {
        if (o.rowThrows) throw new TypeError('fetch failed');
        return json(o.row === undefined ? { name: `${tenant}/current.json`, etag: '"x"', metadata: p } : o.row, o.rowStatus ?? 200);
      }
      if (u.endsWith('current.json')) return json(o.cdn ?? p);
      return json(o.b ?? { ...bundle, tenant });
    });
    const client = createCmsClient({ deliveryBaseUrl: STORAGE, tenant, fetch: fetch as unknown as typeof globalThis.fetch });
    const urls = () => fetch.mock.calls.map(([u]) => String(u));
    return { fetch, client, tenant, p, urls };
  }

  it('reads the release from the origin route (tag cms, revalidate 3600), then the bundle; never the CDN pointer', async () => {
    const { fetch, client, tenant } = originSetup();
    expect((await client.getBundle()).release).toBe(5);
    expect(fetch).toHaveBeenNthCalledWith(1, `https://ref.supabase.co/storage/v1/object/info/public/delivery/${tenant}/current.json`, {
      next: { tags: ['cms'], revalidate: 3600 },
      signal: expect.any(AbortSignal),
    });
    expect(fetch).toHaveBeenNthCalledWith(2, `${STORAGE}/${tenant}/releases/5.json`, { cache: 'force-cache', signal: expect.any(AbortSignal) });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('a failed origin read throws and never reads the CDN pointer (rule 1): network, 5xx, 400 NoSuchKey, not JSON', async () => {
    for (const o of [
      { rowThrows: true },
      { rowStatus: 500, row: {} },
      { rowStatus: 400, row: { statusCode: '404', code: 'NoSuchKey' } },
    ]) {
      const s = originSetup(o);
      await expect(s.client.getBundle()).rejects.toThrow();
      expect(s.urls().some((u) => u.includes('/object/public/') && u.endsWith('current.json'))).toBe(false);
    }
    const notJson = createCmsClient({
      deliveryBaseUrl: STORAGE,
      tenant: 'nj',
      fetch: (async () => new Response('<html>', { status: 200 })) as unknown as typeof fetch,
    });
    await expect(notJson.getBundle()).rejects.toThrow();
  });

  it('metadata that is not this tenant’s pointer throws, without reading the CDN pointer (rule 3)', async () => {
    for (const metadata of [{ release: 5 }, { ...pointer, tenant: 'other' }, { ...pointer, release: '5' }, { ...pointer, bundle: 'releases/4.json' }, [1], 'x']) {
      const tenant = `bad${++tenantSeq}`;
      const s = originSetup({ tenant, row: { name: `${tenant}/current.json`, metadata } });
      await expect(s.client.getBundle()).rejects.toThrow(/cms:/);
      expect(s.urls().some((u) => u.includes('/object/public/') && u.endsWith('current.json'))).toBe(false);
    }
    await expect(originSetup({ row: null }).client.getBundle()).rejects.toThrow(/origin/);
  });

  it('a 200 answer that is not the pointer’s own row is a failed read, never "no metadata" (security review A)', async () => {
    for (const row of [[], {}, { error: 'x' }, { statusCode: '404', code: 'NoSuchKey' }, { name: 'other/current.json', metadata: {} }, { metadata: {} }]) {
      const s = originSetup({ row });
      await expect(s.client.getBundle()).rejects.toThrow(/unexpected origin answer/);
      expect(s.urls().some((u) => u.includes('/object/public/') && u.endsWith('current.json'))).toBe(false);
    }
  });

  it('without metadata ({} or none: a CMS that does not write it), reads the CDN pointer as before (rule 4)', async () => {
    for (const metadata of [{}, null]) {
      const tenant = `absent${++tenantSeq}`;
      const s = originSetup({ tenant, row: { name: `${tenant}/current.json`, metadata } });
      expect((await s.client.getBundle()).release).toBe(5);
      expect(s.urls()[1]).toBe(`${STORAGE}/${s.tenant}/current.json`);
    }
  });

  it('never renders an older release from the CDN pointer than this instance read from the origin (rule 4 guard)', async () => {
    const tenant = 'guarded';
    const at = (n: number) => ({ ...pointer, tenant, release: n, bundle: `releases/${n}.json` });
    // Release 6 read from the origin.
    const row = (metadata: unknown) => ({ name: `${tenant}/current.json`, metadata });
    const first = originSetup({ tenant, row: row(at(6)), b: { ...bundle, tenant, release: 6 } });
    expect((await first.client.getBundle()).release).toBe(6);
    // Then the metadata is gone (a CMS rolled back) and a stale CDN edge serves release 5: refused.
    const stale = originSetup({ tenant, row: row({}), cdn: at(5), b: { ...bundle, tenant, release: 5 } });
    await expect(stale.client.getBundle()).rejects.toThrow(/CDN pointer names release 5, older than release 6/);
    // The same or a newer CDN pointer is fine.
    const same = originSetup({ tenant, row: row({}), cdn: at(6), b: { ...bundle, tenant, release: 6 } });
    expect((await same.client.getBundle()).release).toBe(6);
    const newer = originSetup({ tenant, row: row({}), cdn: at(7), b: { ...bundle, tenant, release: 7 } });
    expect((await newer.client.getBundle()).release).toBe(7);
    // On the origin path too (security review B). Only origin reads raise the guard: read 7 there, then
    // origin metadata naming 6 (a cache race) is refused.
    const origin7 = originSetup({ tenant, row: row(at(7)), b: { ...bundle, tenant, release: 7 } });
    expect((await origin7.client.getBundle()).release).toBe(7);
    const olderOrigin = originSetup({ tenant, row: row(at(6)), b: { ...bundle, tenant, release: 6 } });
    await expect(olderOrigin.client.getBundle()).rejects.toThrow(/origin names release 6, older than release 7/);
  });

  it('throws when the bundle’s release or tenant differs from the metadata’s', async () => {
    await expect(originSetup({ tenant: 'mismatch', b: { ...bundle, tenant: 'mismatch', release: 6 } }).client.getBundle()).rejects.toThrow(/release/);
    const s = originSetup();
    const other = originSetup({ tenant: s.tenant, b: { ...bundle, tenant: 'other' } });
    await expect(other.client.getBundle()).rejects.toThrow(/tenant/);
  });

  it('never uses no-store', async () => {
    const tenant = `ns${++tenantSeq}`;
    const s = originSetup({ tenant, row: { name: `${tenant}/current.json`, metadata: {} } });
    await s.client.getEntries('news');
    for (const [, init] of s.fetch.mock.calls as unknown as Array<[unknown, { cache?: string; next?: { revalidate?: number | false } }]>) {
      expect(init.cache).not.toBe('no-store');
      expect(init.next?.revalidate).not.toBe(0);
    }
  });

  it('a base URL that is not Supabase Storage’s keeps the CDN pointer read (0.2.x behaviour)', async () => {
    const { fetch, client } = setup();
    await client.getBundle();
    expect(String(fetch.mock.calls[0]?.[0])).toBe('https://cdn.example/delivery/t/current.json');
  });
});
