// How the server reads the site's preview page and its picture (privileged/preview/share-card-read.ts; ST-01). The
// site is played by `send`; the last block uses a real server on loopback.
import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { MAX_PAGE_BYTES, MAX_PICTURE_BYTES, USER_AGENT, readPicture, readShareCard, readSharePage, send } = await import('../share-card-read');
type Send = import('../share-card-read').Send;

const SITE = 'https://site.example';
const STORAGE = 'https://store.example';
const PREVIEW = `${SITE}/api/cms/preview?token=secret-token&path=%2Fevents%2Fa`;

type Reply = { status?: number; location?: string; type?: string; cookies?: string[]; body?: string | Uint8Array | (string | Uint8Array)[]; length?: number; hang?: boolean };
/** A site that answers each address with what `replies` says, and records what it was sent. */
function site(replies: Record<string, Reply> | ((url: URL) => Reply)) {
  const asked: { url: string; cookie: string | undefined }[] = [];
  let pulled = 0;
  const play: Send = async (url, { headers }) => {
    asked.push({ url: url.toString(), cookie: headers['cookie'] });
    const reply = typeof replies === 'function' ? replies(url) : (replies[`${url.origin}${url.pathname}`] ?? { status: 404 });
    if (reply.hang) return new Promise(() => {});
    const parts = reply.body === undefined ? [] : Array.isArray(reply.body) ? reply.body : [reply.body];
    return {
      status: reply.status ?? 200,
      location: reply.location ?? null,
      contentType: reply.type ?? 'text/html; charset=utf-8',
      contentLength: reply.length ?? null,
      cookies: reply.cookies ?? [],
      body: (async function* () {
        for (const part of parts) {
          pulled += 1;
          yield typeof part === 'string' ? new TextEncoder().encode(part) : part;
        }
      })(),
      close: () => {},
    };
  };
  return { send: play, asked, pulled: () => pulled };
}

const ENTER: Reply = { status: 307, location: '/events/a', cookies: ['__prerender_bypass=abc; Path=/; HttpOnly', 'cms-preview=tkn; Max-Age=600; Path=/'] };
const PAGE = '<html><head><title>Fundur</title><meta property="og:image" content="/a.jpg"></head><body>x</body></html>';
const two = (page: Reply, enter: Reply = ENTER) => site({ [`${SITE}/api/cms/preview`]: enter, [`${SITE}/events/a`]: page });

describe('the page', () => {
  it('opens the preview route, keeps its cookies, follows the redirect and reads the head', async () => {
    const at = two({ body: PAGE });
    const read = await readSharePage(PREVIEW, { send: at.send });
    expect(read).toMatchObject({ ok: true, head: { title: 'Fundur', ogImage: '/a.jpg' }, cookie: '__prerender_bypass=abc; cms-preview=tkn' });
    expect(read.ok && read.url.href).toBe(`${SITE}/events/a`);
    expect(at.asked).toEqual([
      { url: PREVIEW, cookie: undefined },
      { url: `${SITE}/events/a`, cookie: '__prerender_bypass=abc; cms-preview=tkn' },
    ]);
  });

  it('stops reading at </head>', async () => {
    const at = two({ body: ['<head><title>a</title>', '</head><body>', 'x'.repeat(10), 'y'] });
    expect(await readSharePage(PREVIEW, { send: at.send })).toMatchObject({ ok: true });
    expect(at.pulled()).toBe(2);
  });

  it.each([
    ['another origin', 'https://elsewhere.example/events/a'],
    ['another scheme', 'http://site.example/events/a'],
    ['another port', 'https://site.example:8443/events/a'],
    ['a private address', 'http://169.254.169.254/latest'],
    ['the page that says the preview has ended', '/api/cms/preview?ended=1'],
  ])('never follows a redirect to %s', async (_name, location) => {
    const at = site({ [`${SITE}/api/cms/preview`]: ENTER, [`${SITE}/events/a`]: { status: 307, location } });
    expect(await readSharePage(PREVIEW, { send: at.send })).toEqual({ ok: false });
    expect(at.asked).toHaveLength(2);
  });

  it('follows four redirects and no fifth', async () => {
    const chain = (hops: number) =>
      site((url) => {
        const n = url.pathname === '/api/cms/preview' ? 0 : Number(url.pathname.slice(2));
        return n < hops ? { ...ENTER, location: `/p${n + 1}` } : { body: PAGE };
      });
    expect(await readSharePage(PREVIEW, { send: chain(4).send })).toMatchObject({ ok: true });
    const five = chain(5);
    expect(await readSharePage(PREVIEW, { send: five.send })).toEqual({ ok: false });
    expect(five.asked).toHaveLength(5);
  });

  it.each<[string, Reply]>([
    ['refuses the token', { status: 401, type: 'application/json' }],
    ['answers the page at once', { body: PAGE }],
    ['redirects without a cookie', { status: 307, location: '/events/a' }],
  ])('is not read when the preview route %s', async (_name, enter) => {
    const at = two({ body: PAGE }, enter);
    expect(await readSharePage(PREVIEW, { send: at.send })).toEqual({ ok: false });
    expect(at.asked).toHaveLength(1);
  });

  it.each<[string, Reply]>([
    ['is not there', { status: 404, body: PAGE }],
    ['is not HTML', { type: 'application/json', body: '{}' }],
    ['is too large before its head ends', { body: ['<head>', 'x'.repeat(MAX_PAGE_BYTES), '</head>'] }],
  ])('is not read when the page %s', async (_name, page) => {
    expect(await readSharePage(PREVIEW, { send: two(page).send })).toEqual({ ok: false });
  });

  it('is given up after the time limit, whatever the site does', async () => {
    expect(await readSharePage(PREVIEW, { send: two({ hang: true }).send, timeoutMs: 20 })).toEqual({ ok: false });
  });

  it('never throws, and logs nothing', async () => {
    const log = vi.spyOn(console, 'error');
    const broken: Send = async (url) => {
      throw new Error(`no route to ${url}`);
    };
    expect(await readSharePage(PREVIEW, { send: broken })).toEqual({ ok: false });
    expect(log).not.toHaveBeenCalled();
  });
});

const drawn = { width: 1600, height: 900, src: 'data:image/jpeg;base64,AA==' };
const draw = vi.fn(async () => drawn);
const picture = (url: string | null, at = site({}), over: Partial<Parameters<typeof readPicture>[1]> = {}) =>
  readPicture(url, { page: new URL(`${SITE}/events/a`), siteOrigin: SITE, storageOrigin: STORAGE, cookie: 'cms-preview=tkn', send: at.send, draw, ...over });
const image: Reply = { type: 'image/jpeg', body: new Uint8Array([1, 2, 3]) };

describe('the picture', () => {
  afterEach(() => draw.mockClear());

  it('is none where the page names none', async () => {
    expect(await picture(null)).toEqual({ state: 'none' });
  });

  it('is read from the site, with its cookies, and from the storage, without them', async () => {
    const at = site({ [`${SITE}/a.jpg`]: image, [`${STORAGE}/s/a.jpg`]: image });
    expect(await picture('/a.jpg', at)).toEqual({ state: 'ok', ...drawn });
    expect(await picture(`${STORAGE}/s/a.jpg?token=x`, at)).toEqual({ state: 'ok', ...drawn });
    expect(at.asked.map((a) => a.cookie)).toEqual(['cms-preview=tkn', undefined]);
  });

  it.each([
    'https://third.example/a.jpg',
    'http://site.example/a.jpg',
    'https://user:pass@site.example/a.jpg',
    'https://127.0.0.1/a.jpg',
    'https://169.254.169.254/a.jpg',
    'data:image/png;base64,AAAA',
    'file:///etc/passwd',
  ])('is not asked for at %s', async (url) => {
    const at = site(() => image);
    expect(await picture(url, at)).toEqual({ state: 'unread' });
    expect(at.asked).toHaveLength(0);
  });

  it('follows a redirect on its own origin only', async () => {
    const here = site({ [`${SITE}/a.jpg`]: { status: 302, location: '/b.jpg' }, [`${SITE}/b.jpg`]: image });
    expect(await picture('/a.jpg', here)).toMatchObject({ state: 'ok' });
    const there = site({ [`${SITE}/a.jpg`]: { status: 302, location: `${STORAGE}/b.jpg` }, [`${STORAGE}/b.jpg`]: image });
    expect(await picture('/a.jpg', there)).toEqual({ state: 'unread' });
    expect(there.asked).toHaveLength(1);
  });

  it('is not drawn when it is over 10 MB, said so or not, missing, not decodable or too slow', async () => {
    expect(await picture('/a.jpg', site({ [`${SITE}/a.jpg`]: { ...image, length: MAX_PICTURE_BYTES + 1 } }))).toEqual({ state: 'unread' });
    expect(await picture('/a.jpg', site({ [`${SITE}/a.jpg`]: { body: [new Uint8Array(MAX_PICTURE_BYTES), new Uint8Array(1)] } }))).toEqual({ state: 'unread' });
    expect(await picture('/a.jpg', site({ [`${SITE}/a.jpg`]: { status: 404 } }))).toEqual({ state: 'unread' });
    expect(await picture('/a.jpg', site({ [`${SITE}/a.jpg`]: { hang: true } }), { timeoutMs: 20 })).toEqual({ state: 'unread' });
    expect(draw).not.toHaveBeenCalled();
    expect(await picture('/a.jpg', site({ [`${SITE}/a.jpg`]: image }), { draw: async () => null })).toEqual({ state: 'unread' });
  });
});

describe('the card', () => {
  const card = async (head: string) =>
    readShareCard(PREVIEW, { send: two({ body: `<head>${head}</head>` }).send, storageOrigin: STORAGE, draw });

  it('prefers the Open Graph fields for the shared link and the page\'s own for the search result', async () => {
    expect(
      await card(
        '<title>Fundur | Félagið</title><meta name="description" content="Leit"><link rel="canonical" href="/events/fundur">' +
          '<meta property="og:title" content="Fundur"><meta property="og:description" content="Deilt"><meta property="og:site_name" content="Félagið">',
      ),
    ).toEqual({
      siteName: 'Félagið',
      title: 'Fundur',
      description: 'Deilt',
      picture: { state: 'none' },
      search: { title: 'Fundur | Félagið', description: 'Leit', address: `${SITE}/events/fundur` },
    });
  });

  it('falls back to the page\'s own, names the site by its host and the page by its address, without the query', async () => {
    expect(await card('<title>Fundur</title><meta name="description" content="Leit">')).toMatchObject({
      siteName: 'site.example',
      title: 'Fundur',
      description: 'Leit',
      search: { title: 'Fundur', address: `${SITE}/events/a` },
    });
    expect(await card('')).toMatchObject({ title: null, description: null, search: { title: null, description: null } });
  });

  it('never shows the temporary address of an entry that has none yet', async () => {
    expect(await card('<link rel="canonical" href="/events/forskodun--0f0">')).toMatchObject({ search: { address: SITE } });
  });

  it('is null when the page could not be read', async () => {
    expect(await readShareCard(PREVIEW, { send: two({ status: 500 }).send, storageOrigin: STORAGE, draw })).toBeNull();
  });
});

describe('the user agent', () => {
  it('is our own, and is one Next.js puts the metadata in the head for', async () => {
    const { HTML_LIMITED_BOT_UA_RE } = (await import('next/dist/shared/lib/router/utils/html-bots')) as { HTML_LIMITED_BOT_UA_RE: RegExp };
    expect(USER_AGENT).toMatch(/^cms-share-card\//);
    expect(HTML_LIMITED_BOT_UA_RE.test(USER_AGENT)).toBe(true);
  });
});

describe('send, on loopback', () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

  it('reads a real server\'s redirect, cookies and page', async () => {
    server = createServer((req, res) => {
      if (req.url!.startsWith('/api/cms/preview')) {
        res.writeHead(307, { location: '/a', 'set-cookie': ['one=1; Path=/', 'two=2; Path=/'] });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(req.headers.cookie === 'one=1; two=2' && req.headers['user-agent'] === USER_AGENT ? PAGE : '<head></head>');
    });
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    const port = (server.address() as { port: number }).port;
    expect(await readSharePage(`http://127.0.0.1:${port}/api/cms/preview?token=t`, { send })).toMatchObject({ ok: true, head: { title: 'Fundur' } });
  });

  it('sends nothing to an address that is not public, loopback aside', async () => {
    for (const url of ['https://10.0.0.1/a', 'https://192.168.1.1/a', 'https://[fd00::1]/a']) {
      await expect(send(new URL(url), { headers: {}, signal: AbortSignal.timeout(2000) })).rejects.toThrow('address refused');
    }
  });
});
