import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEntryMarkers, parseReleaseMarker, signWebhook, type Bundle } from '@litljomi/cms-sdk';
import { FIXTURES_ROOT } from './fixture-server.ts';
import { SITE_BUILDS, startSite, WEBHOOK_SECRETS, type RunningSite } from './harness.ts';

const bundle = JSON.parse(readFileSync(join(FIXTURES_ROOT, 'delivery', 'demo', 'releases', '1.json'), 'utf8')) as Bundle;
const events = bundle.entries['event'] ?? [];
/** The fixture's event `x`. A fixture without it fails the tests that use it, not the file's loading. */
function eventX(): (typeof events)[number] {
  const x = events.find((e) => e.slug === 'x'); // the fixture itself is checked in fixtures.test.ts
  if (x === undefined) throw new Error('the fixture bundle has no event with slug x');
  return x;
}

let site: RunningSite;

const get = (path: string) => fetch(site.url + path);
function revalidate(o: { body?: string; secret?: string; signature?: string; ts?: number } = {}) {
  const body = o.body ?? '{"release":1}';
  const ts = o.ts ?? Math.floor(Date.now() / 1000);
  const signature = o.signature ?? signWebhook(body, o.secret ?? WEBHOOK_SECRETS[0] ?? '', ts);
  return fetch(`${site.url}/api/cms/revalidate`, {
    method: 'POST',
    body,
    headers: { 'x-cms-timestamp': String(ts), 'x-cms-signature': signature },
  });
}

// The site built on each Next.js major in SITE_BUILDS (plan M3-13; spec §7.3, A12): apps/demo-site on
// Next.js 16. The SDK's unit tests cover Next.js 15.
describe.each(SITE_BUILDS)('demo site (%s) against the fixture bundle', (build) => {
  beforeAll(async () => {
    site = await startSite({ build });
  });
  afterAll(async () => {
    await site?.stop();
  });
  it('was built with the Next.js major it names', () => {
    expect(`next${site.nextVersion.split('.')[0]}`).toBe(build);
  });
  it('/events/x renders a marker with the bundle hash and the content', async () => {
    const x = eventX();
    const res = await get('/events/x');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(parseEntryMarkers(html)).toEqual([{ id: x.id, hash: x.contentHash }]);
    expect(html).toContain(String((x.data as { title: string }).title));
    expect(parseReleaseMarker(html)).toBe(bundle.release);
  });
  // Media library L3: an image is delivered with its file's caption and credit, and the site renders
  // both under it. The fixture's event x has one video whose still carries them.
  it("/events/x renders an image with its file's caption and credit", async () => {
    const res = await get('/events/x');
    expect(res.status).toBe(200);
    const html = await res.text();
    const figcaption = /<figcaption>(.*?)<\/figcaption>/s.exec(html)?.[1] ?? '';
    expect(figcaption).toContain('Gestir við opnun');
    expect(figcaption).toContain('Anna Önnudóttir');
    expect(html).toContain('alt="Kyrrmynd úr upptökunni"');
  });
  it('/events/x opens its links to other sites in a new tab, from a link field and from a video', async () => {
    const html = await (await get('/events/x')).text();
    for (const href of ['https://example.is/skraning', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ']) {
      expect(html).toContain(`<a href="${href}" target="_blank" rel="noopener noreferrer">`);
    }
  });
  it('/events/jolamarkadur draws inline code, a table and the site’s own component, and nothing for one it has none of', async () => {
    const res = await get('/events/jolamarkadur');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<p>Sendu á <code>jol@example.is</code></p>');
    expect(html).toContain(
      '<div class="cms-table"><table><caption>Opnunartímar</caption><thead><tr><th scope="col">Dagur</th><th scope="col">Tími</th></tr></thead><tbody><tr><td>Laugardagur</td><td>12–18</td></tr></tbody></table></div><figure data-insert="attendance-chart" data-choice="line">',
    );
    expect(html.match(/data-insert=/g)).toHaveLength(1);
  });
  it('/events lists every event with its marker', async () => {
    expect(events.length, 'the listing needs more than one event to prove anything').toBeGreaterThan(1);
    const res = await get('/events');
    expect(res.status).toBe(200);
    const html = await res.text();
    const markers = parseEntryMarkers(html);
    expect(markers).toHaveLength(events.length);
    for (const e of events) {
      expect(markers).toContainEqual({ id: e.id, hash: e.contentHash });
      expect(html).toContain(`/events/${e.slug}`);
    }
    expect(parseReleaseMarker(html)).toBe(bundle.release);
  });
  // Decision 107: the page that proves the editors' order, by its markers in document order.
  it('/partners lists every partner with its marker, in the bundle\'s order', async () => {
    const partners = bundle.entries['partner'] ?? [];
    const ids = partners.map((e) => e.id);
    expect(ids, 'an order that sorting by id would also give proves nothing').not.toEqual([...ids].sort());
    const res = await get('/partners');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(parseEntryMarkers(html)).toEqual(partners.map((e) => ({ id: e.id, hash: e.contentHash })));
    for (const e of partners) expect(html).toContain(String(e.title));
    expect(html).toContain('<a href="https://example.is/" target="_blank" rel="noopener noreferrer">');
  });
  it('an unknown slug gives 404', async () => {
    expect((await get('/events/no-such-event')).status).toBe(404);
  });
  it('revalidate: a bad signature gives 401, a stale timestamp 401, a valid one (either secret) 200', async () => {
    expect((await revalidate({ signature: 'a'.repeat(64) })).status).toBe(401);
    expect((await revalidate({ secret: 'wrong' })).status).toBe(401);
    expect((await revalidate({ ts: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(401);
    const ok = await revalidate();
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { revalidated: boolean }).revalidated).toBe(true);
    expect((await revalidate({ secret: WEBHOOK_SECRETS[1] ?? '' })).status).toBe(200);
  });
  it('still serves the event pages after revalidation', async () => {
    const x = eventX();
    const res = await get('/events/x');
    expect(res.status).toBe(200);
    expect(parseEntryMarkers(await res.text())).toEqual([{ id: x.id, hash: x.contentHash }]);
  });
});
