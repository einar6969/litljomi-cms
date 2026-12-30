// A preview on the built site (architecture §7.5), against a stand-in for the CMS's preview endpoint: what
// a preview that can't be shown says, what only fails it for a moment, and that a visitor never notices either.
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PREVIEW_ENDED_PATH, signPreviewToken, type Bundle } from '@litljomi/cms-sdk';
import { FIXTURES_ROOT } from './fixture-server.ts';
import { PREVIEW_SECRET, startSite, type RunningSite } from './harness.ts';

const bundle = JSON.parse(readFileSync(join(FIXTURES_ROOT, 'delivery', 'demo', 'releases', '1.json'), 'utf8')) as Bundle;
const x = (bundle.entries['event'] ?? []).find((e) => e.slug === 'x')!;
const PUBLISHED = String((x.data as { title: string }).title);
const DRAFT = 'Uppkast sem enginn annar sér';
const ENTRY_URL = `https://cms.example/t/demo/event/${x.id}`;
/** What the SDK's marks are made of: the two characters, many in a row. */
const MARK = /[\u200c\u200d]{41}/;
const preview = { entryId: x.id, draftVersion: 1, expiresAt: 0, entryUrl: ENTRY_URL, gaps: [], fields: [{ path: 'title', label: 'Title' }] };
const draftBundle = { ...bundle, preview, entries: { ...bundle.entries, event: bundle.entries['event']!.map((e) => (e.id === x.id ? { ...e, title: DRAFT, data: { ...(e.data as object), title: DRAFT } } : e)) } };

let cms: Server;
let site: RunningSite;
/** What the stand-in answers. */
let answer: { status: number; body: unknown };

/** A browser's cookies for the site, kept by hand: `fetch` has none. */
class Browser {
  readonly cookies = new Map<string, string>();
  async get(path: string): Promise<Response> {
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(new URL(path, site.url), { redirect: 'manual', headers: cookie === '' ? {} : { cookie } });
    for (const line of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      // Deleted as a browser deletes one: by a date in the past, not by an empty value.
      const expires = /;\s*expires=([^;]+)/i.exec(line)?.[1];
      if (expires !== undefined && Date.parse(expires) <= Date.now()) this.cookies.delete(name!);
      else this.cookies.set(name!, value!);
    }
    return res;
  }
}
async function previewing(): Promise<Browser> {
  answer = { status: 200, body: draftBundle };
  const token = signPreviewToken({ tenant: 'demo', entry_id: '0b1c2d3e-4f50-4617-8899-aabbccddeeff', draft_version: 1, exp: Math.floor(Date.now() / 1000) + 600 }, PREVIEW_SECRET);
  const browser = new Browser();
  expect((await browser.get(`/api/cms/preview?token=${token}&path=%2Fevents%2Fx`)).status).toBe(307);
  expect([...browser.cookies.keys()].sort()).toEqual(['__prerender_bypass', 'cms-preview', 'cms-preview-open']);
  expect(await (await browser.get('/events/x')).text()).toContain(DRAFT);
  return browser;
}
/**
 * The preview can't be shown: every page goes to the one that says so, again and again (another tab of
 * the browser sends the same cookies), and published content never stands in for it. Leaving by that
 * page's link makes the browser a visitor's.
 */
async function expectEnded(browser: Browser) {
  for (const path of ['/events/x', '/events', '/events/x']) {
    const refused = await browser.get(path);
    expect([path, refused.status, refused.headers.get('location')]).toEqual([path, 307, PREVIEW_ENDED_PATH]);
    const said = await browser.get(PREVIEW_ENDED_PATH);
    expect(said.status).toBe(200);
    const html = await said.text();
    expect(html).not.toContain(PUBLISHED);
    expect(html).not.toContain(DRAFT);
    expect(html).toContain('href="?end=1"');
  }
  const left = await browser.get('/api/cms/preview?end=1');
  expect([left.status, left.headers.get('location')]).toEqual([307, '/']);
  expect([...browser.cookies]).toEqual([]);
  const after = await browser.get('/events/x');
  expect(after.status).toBe(200);
  expect(await after.text()).toContain(PUBLISHED);
}

describe('preview on the built demo site', () => {
  beforeAll(async () => {
    cms = createServer((_req, res) => {
      res.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.body));
    });
    await new Promise<void>((resolve) => cms.listen(0, '127.0.0.1', resolve));
    const address = cms.address();
    site = await startSite({ previewBaseUrl: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
  });
  afterAll(async () => {
    await site?.stop();
    await new Promise((resolve) => cms.close(resolve));
  });
  beforeEach(() => {
    answer = { status: 500, body: { error: 'error' } };
  });

  it.each([
    [401, 'invalid_token'],
    [404, 'not_found'],
    [422, 'draft_invalid'],
  ])('a refusal (%i %s) is said on every page until the editor leaves', async (status, error) => {
    const browser = await previewing();
    answer = { status, body: { error } };
    await expectEnded(browser);
  });

  it('an expired preview is said so too, and never shows the published page in its place', async () => {
    const browser = await previewing();
    browser.cookies.delete('cms-preview'); // as the browser does at the cookie's expiry, the token's own
    await expectEnded(browser);
  });

  it('a draft that could not be published shows again once it can, on the same token', async () => {
    const browser = await previewing();
    answer = { status: 422, body: { error: 'draft_invalid' } };
    expect((await browser.get('/events/x')).status).toBe(307);
    answer = { status: 200, body: draftBundle };
    expect(await (await browser.get('/events/x')).text()).toContain(DRAFT);
  });

  it('a failure of the CMS fails the page and keeps the preview: the next load shows the draft again', async () => {
    const browser = await previewing();
    answer = { status: 500, body: { error: 'error' } };
    expect((await browser.get('/events/x')).status).toBe(500);
    expect(browser.cookies.size).toBe(3);
    answer = { status: 200, body: draftBundle };
    expect(await (await browser.get('/events/x')).text()).toContain(DRAFT);
  });

  // What the CMS makes of an unfinished draft (decision 117.8, its privileged/preview/fill.ts): an address no
  // release has, a marked title, and a grey frame that is its own address, here for the still a video lacks
  // (where its field requires one, which the demo's own does not). The site as it stands shows them all.
  it('an unfinished draft is shown at its temporary address, with a frame next/image takes as it is, to the preview alone', async () => {
    const browser = await previewing();
    const path = `/events/forskodun--${x.id}`;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900"><rect width="100%" height="100%" fill="#c9c9c9"/></svg>';
    const still = { id: '00000000-0000-0000-0000-000000000000', url: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, width: 1600, height: 900, mime: 'image/svg+xml', alt: '[Vantar: Kyrrmynd]', focal: null, caption: null, credit: null };
    const video = { provider: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Myndband', still };
    const unfinished = { ...x, slug: path.slice('/events/'.length), title: '[Vantar: Title]', data: { ...(x.data as object), title: '[Vantar: Title]', program: { videos: [{ _key: 'a', value: video }] } } };
    answer = { status: 200, body: { ...bundle, entries: { ...bundle.entries, event: [...bundle.entries['event']!, unfinished] } } };
    const shown = await browser.get(path);
    expect(shown.status).toBe(200);
    const html = await shown.text();
    expect(html).toContain('<h1>[Vantar: Title]</h1>');
    const img = /<img[^>]*alt="\[Vantar: Kyrrmynd\]"[^>]*>/.exec(html)?.[0];
    expect(img).toContain(`src="${still.url}"`);
    expect(img).not.toContain('srcSet');
    expect(html).not.toContain('/_next/image?url=data');
    expect(await (await browser.get('/events')).text()).toContain(`href="${path}"`);
    expect((await new Browser().get(path)).status).toBe(404);
  });

  it('a preview marks the entry\'s texts and tells the page where to edit them, on every page of the site', async () => {
    const browser = await previewing();
    const html = await (await browser.get('/events/x')).text();
    expect(html).toMatch(new RegExp(`<h1>${DRAFT}${MARK.source}</h1>`));
    // A page that is not there too: were it served as it was built, `CmsPreview` would end a preview that is open.
    for (const path of ['/events', '/partners', '/events/none', '/none/at/all']) expect([path, (await (await browser.get(path)).text()).includes(ENTRY_URL)]).toEqual([path, true]);
  });

  it('after a deploy the browser has only the cookies the site did not make: pages are the published ones, and say nothing of the draft', async () => {
    const browser = await previewing();
    browser.cookies.set('__prerender_bypass', 'of-the-build-before');
    const html = await (await browser.get('/events/x')).text();
    expect(html).toContain(PUBLISHED);
    expect(html).not.toContain(DRAFT);
    // What `CmsPreview` goes by there, in the browser (apps/cms/e2e/click-to-field.spec.ts).
    expect(browser.cookies.get('cms-preview-open')).toBe('0b1c2d3e-4f50-4617-8899-aabbccddeeff');
  });

  it('a visitor sees the published page whatever the CMS answers, with no mark and nothing of the preview in it', async () => {
    const res = await new Browser().get('/events/x');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(PUBLISHED);
    expect(html).not.toMatch(MARK);
    expect(html).not.toContain('data-cms-preview');
    expect(res.headers.get('x-nextjs-cache')).toBe('HIT');
  });
});
