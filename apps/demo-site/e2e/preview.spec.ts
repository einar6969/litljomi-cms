// A preview on the built site (architecture §7.5), against a stand-in for the CMS's preview endpoint: what
// ends a preview, what only fails it for a moment, and that a visitor never notices either.
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PREVIEW_END_PATH, signPreviewToken, type Bundle } from '@litljomi/cms-sdk';
import { FIXTURES_ROOT } from './fixture-server.ts';
import { PREVIEW_SECRET, startSite, type RunningSite } from './harness.ts';

const bundle = JSON.parse(readFileSync(join(FIXTURES_ROOT, 'delivery', 'demo', 'releases', '1.json'), 'utf8')) as Bundle;
const x = (bundle.entries['event'] ?? []).find((e) => e.slug === 'x')!;
const PUBLISHED = String((x.data as { title: string }).title);
const DRAFT = 'Uppkast sem enginn annar sér';
const draftBundle = { ...bundle, entries: { ...bundle.entries, event: bundle.entries['event']!.map((e) => (e.id === x.id ? { ...e, title: DRAFT, data: { ...(e.data as object), title: DRAFT } } : e)) } };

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
  expect([...browser.cookies.keys()].sort()).toEqual(['__prerender_bypass', 'cms-preview']);
  expect(await (await browser.get('/events/x')).text()).toContain(DRAFT);
  return browser;
}
/** The preview is over on `path`: the browser ends on the page that says so, and then sees the site as anyone does. */
async function expectEnded(browser: Browser, path: string) {
  const refused = await browser.get(path);
  expect([refused.status, refused.headers.get('location')]).toEqual([307, PREVIEW_END_PATH]);
  const left = await browser.get(PREVIEW_END_PATH);
  expect([left.status, left.headers.get('location')]).toEqual([307, '/api/cms/preview?ended=1']);
  expect([...browser.cookies]).toEqual([]);
  const said = await browser.get('/api/cms/preview?ended=1');
  expect(said.status).toBe(200);
  const html = await said.text();
  expect(html).not.toContain(PUBLISHED);
  expect(html).not.toContain(DRAFT);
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
  ])('a refusal (%i %s) ends the preview on any page', async (status, error) => {
    for (const path of ['/events/x', '/events']) {
      const browser = await previewing();
      answer = { status, body: { error } };
      await expectEnded(browser, path);
    }
  });

  it('an expired preview ends, and never shows the published page in its place', async () => {
    const browser = await previewing();
    browser.cookies.delete('cms-preview'); // as the browser does at the cookie's Max-Age, the token's expiry
    await expectEnded(browser, '/events/x');
  });

  it('a failure of the CMS fails the page and keeps the preview: the next load shows the draft again', async () => {
    const browser = await previewing();
    answer = { status: 500, body: { error: 'error' } };
    expect((await browser.get('/events/x')).status).toBe(500);
    expect(browser.cookies.size).toBe(2);
    answer = { status: 200, body: draftBundle };
    expect(await (await browser.get('/events/x')).text()).toContain(DRAFT);
  });

  it('a visitor sees the published page whatever the CMS answers', async () => {
    const res = await new Browser().get('/events/x');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(PUBLISHED);
  });
});
