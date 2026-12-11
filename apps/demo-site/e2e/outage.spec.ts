// Plan A8 on a real server: the site's delivery reads made to fail right after a publish (a signed
// revalidation, which expires the `cms` tag at once), on `next start` of each supported major.
//
// What this proves is the SDK's side: how long a request waits, that a read the SDK gives up on is
// let go (the connection closed), and that nothing a failure produced reaches the fetch cache, so
// the first request after the outage renders the current release. What a visitor sees while a
// render fails is the host's: on Vercel the last good page (STALE, plan A8), on `next start` an
// error page for a page whose cache entry the revalidation expired. The test accepts either, as long
// as it is the last good content or an error, never other content, an empty page or a 404.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { entryContentHash } from '@litljomi/cms-schema';
import { CMS_READ_TIMEOUT_MS, parseReleaseMarker, signWebhook, type Bundle, type BundleEntry, type Pointer } from '@litljomi/cms-sdk';
import { FIXTURES_ROOT } from './fixture-server.ts';
import { startFaultServer, type FaultServer, type Seen } from './fault-server.ts';
import { SITE_BUILDS, startSite, WEBHOOK_SECRETS, type RunningSite } from './harness.ts';

const release1 = JSON.parse(readFileSync(join(FIXTURES_ROOT, 'delivery', 'demo', 'releases', '1.json'), 'utf8')) as Bundle;

/** Release `n`: release 1 with event x retitled `Opið hús <n>` and, from release 2, a new event `z`. */
function release(n: number): Bundle {
  const events = (release1.entries['event'] ?? []).map((e) => (e.slug === 'x' ? withHash({ ...e, data: { ...e.data, title: `Opið hús ${n}` } }) : e));
  const template = events.find((e) => e.slug !== 'x') ?? events[0]!;
  const z = withHash({ ...template, id: '7f1c2a40-0000-4000-8000-0000000000a8', slug: 'z', title: 'Nýr viðburður', data: { ...template.data, title: 'Nýr viðburður' } });
  return { ...release1, release: n, entries: { ...release1.entries, event: [...events, z] } };
}
function withHash(e: BundleEntry): BundleEntry {
  const { contentHash: _old, ...record } = e;
  return { ...record, contentHash: entryContentHash(record as Record<string, unknown>) } as BundleEntry;
}
const pointerFor = (n: number): Pointer => ({ format: 1, tenant: 'demo', release: n, bundle: `releases/${n}.json`, generatedAt: '2026-11-16T09:00:00.000Z' });

/** Waits a request may take beyond the timeout itself (render, a second read, a slow CI machine). */
const SLACK_MS = 8_000;
/** The test's own limit on a request: well under the 300 s the A8 test saw, well over the timeout. */
const CLIENT_LIMIT_MS = 45_000;

describe.each(SITE_BUILDS)('demo site (%s) with storage failing right after a publish (plan A8)', (build) => {
  let site: RunningSite;
  let fault: FaultServer;

  beforeAll(async () => {
    fault = await startFaultServer();
    site = await startSite({ deliveryBaseUrl: fault.deliveryBaseUrl, build });
  });
  afterAll(async () => {
    await site?.stop();
    await fault?.close();
  });

  async function get(path: string): Promise<{ status: number; html: string; ms: number }> {
    const start = Date.now();
    try {
      const res = await fetch(site.url + path, { signal: AbortSignal.timeout(CLIENT_LIMIT_MS) });
      const html = await res.text();
      return { status: res.status, html, ms: Date.now() - start };
    } catch {
      return { status: 0, html: '', ms: Date.now() - start }; // the test gave up waiting
    }
  }
  async function publish(): Promise<void> {
    const body = '{"release":0}';
    const ts = Math.floor(Date.now() / 1000);
    const res = await fetch(`${site.url}/api/cms/revalidate`, {
      method: 'POST',
      body,
      headers: { 'x-cms-timestamp': String(ts), 'x-cms-signature': signWebhook(body, WEBHOOK_SECRETS[0] ?? '', ts) },
    });
    expect(res.status).toBe(200);
  }
  /** The page shows release `n`'s event x, with that release's marker. */
  function showsRelease(html: string, n: number) {
    expect(html).toContain(`Opið hús ${n}`);
    expect(parseReleaseMarker(html)).toBe(n);
  }
  /** While a render fails: the last good page (release `lastGood`), or an error. Never a 404, other content or an empty 200. */
  function lastGoodOrError(r: { status: number; html: string }, lastGood: number) {
    expect(r.status, 'the request was answered').not.toBe(0);
    expect([200, 500]).toContain(r.status);
    if (r.status === 200) showsRelease(r.html, lastGood);
  }
  /** Every read of `kind` answered with `fault` since `from` was let go by the site within the timeout. */
  function letGo(from: number, kind: Seen['kind'], f: Seen['fault']) {
    const hung = fault.seen.slice(from).filter((s) => s.kind === kind && s.fault === f);
    expect(hung.length, `a ${kind} read was made`).toBeGreaterThan(0);
    for (const s of hung) {
      expect(s.abandonedAt, `${s.path} was closed by the site`).not.toBeNull();
      expect(s.abandonedAt! - s.at).toBeLessThan(CMS_READ_TIMEOUT_MS + 2_000);
    }
  }

  it('serves release 2 once it is published', async () => {
    fault.write('releases/2.json', release(2));
    fault.write('current.json', pointerFor(2));
    await publish();
    const r = await get('/events/x');
    expect(r.status).toBe(200);
    showsRelease(r.html, 2);
    expect((await get('/events/z')).status).toBe(200);
  });

  it('CASE 1, storage hangs: a page rendered before waits about the timeout, not the function limit', async () => {
    fault.set({ pointer: 'hang' });
    const from = fault.seen.length;
    await publish();
    const r = await get('/events/x');
    expect(r.ms).toBeGreaterThanOrEqual(CMS_READ_TIMEOUT_MS - 500);
    expect(r.ms).toBeLessThan(CMS_READ_TIMEOUT_MS + SLACK_MS);
    lastGoodOrError(r, 2);
    letGo(from, 'pointer', 'hang');
  });

  it('CASE 1, storage hangs: an address never rendered answers an error within the timeout, and no 404 is kept', async () => {
    const from = fault.seen.length;
    const r = await get('/events/added-later');
    expect(r.ms).toBeLessThan(CMS_READ_TIMEOUT_MS + SLACK_MS);
    expect(r.status).toBe(500);
    letGo(from, 'pointer', 'hang');
  });

  it('recovers on the first request after the hang, with the release published during it', async () => {
    fault.write('releases/3.json', release(3));
    fault.write('current.json', pointerFor(3));
    fault.set({ pointer: 'ok' });
    const r = await get('/events/x');
    expect(r.status).toBe(200);
    expect(r.ms).toBeLessThan(5_000);
    showsRelease(r.html, 3);
    expect((await get('/events/z')).status).toBe(200);
    // The failed render of a never-rendered address left nothing behind: still an unknown event.
    expect((await get('/events/added-later')).status).toBe(404);
  });

  it('CASE 2, storage answers 503: no wait; an address never rendered answers an error (not fixed by the timeout)', async () => {
    fault.set({ pointer: '503' });
    await publish();
    const r = await get('/events/x');
    expect(r.ms).toBeLessThan(5_000);
    lastGoodOrError(r, 3);
    const fresh = await get('/events/never-requested');
    expect(fresh.ms).toBeLessThan(5_000);
    expect(fresh.status).toBe(500);
  });

  it('CASE 2: the 503 is not kept as the pointer; the first request after recovery renders the current release', async () => {
    fault.set({ pointer: 'ok' });
    const r = await get('/events/x');
    expect(r.status).toBe(200);
    showsRelease(r.html, 3);
    expect((await get('/events/never-requested')).status).toBe(404);
  });

  it('a bundle whose body never ends times out, is let go and is not kept: the next request reads it whole', async () => {
    fault.write('releases/4.json', release(4));
    fault.write('current.json', pointerFor(4));
    fault.set({ bundle: 'slow-body' });
    const from = fault.seen.length;
    await publish();
    const r = await get('/events/x');
    expect(r.ms).toBeGreaterThanOrEqual(CMS_READ_TIMEOUT_MS - 500);
    expect(r.ms).toBeLessThan(CMS_READ_TIMEOUT_MS + SLACK_MS);
    lastGoodOrError(r, 3);
    letGo(from, 'bundle', 'slow-body');
    // The bundle is read with force-cache: half a bundle kept there would be served for good.
    fault.set({ bundle: 'ok' });
    const after = await get('/events/x');
    expect(after.status).toBe(200);
    showsRelease(after.html, 4);
  });

  it('the fetch cache holds only whole 200 answers: valid pointers and bundles', () => {
    const dir = join(site.appDir, '.next', 'cache', 'fetch-cache');
    const files = readdirSync(dir).filter((f) => !f.startsWith('.') && f !== 'tags-manifest.json');
    let bundles = 0;
    for (const f of files) {
      const entry = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { kind: string; data: { status: number; body: string; url: string } };
      expect(entry.kind, f).toBe('FETCH');
      expect(entry.data.status, `${f} ${entry.data.url}`).toBe(200);
      const body = JSON.parse(Buffer.from(entry.data.body, 'base64').toString('utf8')) as Partial<Bundle & Pointer> & { metadata?: Pointer };
      // The origin route answers the pointer's object row, whose metadata is the pointer.
      const value: Partial<Bundle & Pointer> = entry.data.url.includes('/object/info/public/') ? (body.metadata ?? {}) : body;
      expect(value.format, entry.data.url).toBe(1);
      expect(value.tenant, entry.data.url).toBe('demo');
      if (entry.data.url.includes('/releases/')) {
        bundles++;
        expect(entry.data.url).toContain(`/releases/${value.release}.json`);
        expect(typeof value.entries).toBe('object');
      }
    }
    expect(bundles).toBeGreaterThanOrEqual(4);
  });

  it('read every release from the origin route, as live sites do, and never the pointer file the CDN serves', () => {
    const routes = (kind: Seen['kind']) => new Set(fault.seen.filter((s) => s.kind === kind).map((s) => s.route));
    expect([...routes('pointer')]).toEqual(['origin']);
    expect([...routes('bundle')]).toEqual(['public']);
  });
}, 60_000);
