import { describe, expect, it, vi } from 'vitest';
import {
  CmsPreviewError,
  PREVIEW_COOKIE,
  PREVIEW_ENDED_PATH,
  createCmsClient,
  createPreviewHandler,
  parsePreviewSecrets,
  readPreviewToken,
  safePreviewPath,
  signPreviewToken,
  type Bundle,
  type PreviewClaims,
} from '../index.ts';
import { marksIn } from '../marks.ts';
import { PREVIEW_OPEN_COOKIE, isPreviewId, openedPreview, previewOpenCookie, readPreviewMark, withPreviewMark } from '../preview-cookie.ts';

const NOW = 1_800_000_000;
// Test values only, each 32 characters or more (MIN_PREVIEW_SECRET_LENGTH).
const P1 = 'preview-1-test-secret-0123456789abcdef';
const P2 = 'preview-2-test-secret-0123456789abcdef';
const ENTRY = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';
const claims = (o: Partial<PreviewClaims> = {}): PreviewClaims => ({ tenant: 'demo', entry_id: ENTRY, draft_version: 3, exp: NOW + 600, ...o });
const token = (o: Partial<PreviewClaims> = {}, secret = P1) => signPreviewToken(claims(o), secret);

function setup(o: { secrets?: () => string[] } = {}) {
  const enableDraftMode = vi.fn();
  const disableDraftMode = vi.fn();
  const handler = createPreviewHandler({ tenant: 'demo', secrets: o.secrets ?? (() => [P1, P2]), enableDraftMode, disableDraftMode, now: () => NOW * 1000 });
  const get = (query: Record<string, string>, origin = 'https://site.example') =>
    handler(new Request(`${origin}/api/cms/preview?${new URLSearchParams(query).toString()}`));
  return { enableDraftMode, disableDraftMode, get };
}

describe('createPreviewHandler', () => {
  it('a valid token enables draft mode, sets the token cookie until its expiry and redirects to the path', async () => {
    const { enableDraftMode, get } = setup();
    const t = token();
    const res = await get({ token: t, path: '/events/x' });
    expect(res.status).toBe(307);
    // With what was opened, for the tab alone (`preview-tab.ts`).
    expect(res.headers.get('location')).toBe(`/events/x#cms-preview=${ENTRY}`);
    expect(enableDraftMode).toHaveBeenCalledTimes(1);
    // The second says which preview is open: the page's script may read it, so it holds nothing else.
    expect(res.headers.getSetCookie()).toEqual([
      `${PREVIEW_COOKIE}=${t}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax; Secure`,
      `__Host-${PREVIEW_OPEN_COOKIE}=${ENTRY}; Path=/; SameSite=Lax; Secure`,
    ]);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });
  it('accepts the second secret during rotation, and leaves Secure off on plain http', async () => {
    const { get } = setup();
    const res = await get({ token: token({}, P2), path: '/' }, 'http://localhost:3101');
    expect(res.status).toBe(307);
    expect(res.headers.get('set-cookie')).not.toMatch(/Secure|__Host-/);
  });
  it('draft mode only after a valid token: missing, tampered, wrong secret, expired, other tenant all give 401', async () => {
    const { enableDraftMode, get } = setup();
    const t = token();
    const tampered = `${t.slice(0, -2)}${t.endsWith('AA') ? 'BB' : 'AA'}`;
    const cases: Array<Record<string, string>> = [
      {},
      { token: '' },
      { token: 'not-a-token' },
      { token: tampered },
      { token: token({}, 'another-site-secret-0123456789abcdef') },
      { token: token({ exp: NOW }) },
      { token: token({ exp: NOW + 3600 }) },
      { token: token({ tenant: 'labak' }) },
    ];
    for (const query of cases) {
      const res = await get({ ...query, path: '/events/x' });
      expect(res.status, JSON.stringify(query)).toBe(401);
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(res.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(enableDraftMode).not.toHaveBeenCalled();
  });
  it('refuses a path that is not on the site with 400, before draft mode', async () => {
    const { enableDraftMode, get } = setup();
    for (const path of [
      '', 'events/x', '//evil.example/x', '/\\evil.example', 'https://evil.example/', '/a\nb', 'javascript:alert(1)',
      // Dot segments that normalise to a protocol-relative path (security review B1).
      '/.//evil.example', '/%2e//evil.example', '/%2E//evil.example', '/a/..//evil.example', '/./%2e//evil.example',
    ]) {
      expect((await get({ token: token(), path })).status, path).toBe(400);
    }
    expect((await get({ token: token() })).status).toBe(400);
    expect(enableDraftMode).not.toHaveBeenCalled();
  });
  it('a broken secret list gives a plain 500 and no draft mode', async () => {
    for (const secrets of [
      () => [],
      () => [P1, ' '],
      () => { throw new Error('CMS_PREVIEW_SECRETS is not set'); },
      // Security review B5: a secret under 32 characters is a broken list, not a usable one.
      () => [P1, 'x'.repeat(31)],
      () => ['preview-1'],
    ]) {
      const { enableDraftMode, get } = setup({ secrets });
      const res = await get({ token: token(), path: '/' });
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ preview: false });
      expect(enableDraftMode).not.toHaveBeenCalled();
    }
  });
  it('trims the secrets', async () => {
    const { get } = setup({ secrets: () => [` ${P1} `] });
    expect((await get({ token: token(), path: '/' })).status).toBe(307);
  });
});

describe('a preview that has ended', () => {
  it('the page that says so changes nothing, so no tab loses its preview to another', async () => {
    const { enableDraftMode, disableDraftMode, get } = setup();
    const res = await get(Object.fromEntries(new URL(PREVIEW_ENDED_PATH, 'https://site.example').searchParams));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('set-cookie')).toBeNull();
    const html = await res.text();
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('<a href="?end=1">');
    expect(disableDraftMode).not.toHaveBeenCalled();
    expect(enableDraftMode).not.toHaveBeenCalled();
  });
  it('its link leaves draft mode, deletes both cookies and goes to the home page', async () => {
    const { enableDraftMode, disableDraftMode, get } = setup();
    const res = await get({ end: '1' });
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('/');
    expect(res.headers.getSetCookie()).toEqual([
      `${PREVIEW_COOKIE}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax`,
      `__Host-${PREVIEW_OPEN_COOKIE}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax; Secure`,
    ]);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(disableDraftMode).toHaveBeenCalledTimes(1);
    expect(enableDraftMode).not.toHaveBeenCalled();
  });
  it('both work without usable secrets: they show nothing of a preview', async () => {
    const { get } = setup({ secrets: () => [] });
    expect((await get({ ended: '1' })).status).toBe(200);
    expect((await get({ end: '1' })).status).toBe(307);
  });
});

describe('openedPreview', () => {
  it('only by its own cookie, whatever version of the SDK set it', () => {
    expect(openedPreview(`a=b; ${PREVIEW_OPEN_COOKIE}=${ENTRY}`, false)).toBe(ENTRY);
    expect(openedPreview(`${previewOpenCookie(true)}=${ENTRY}; a=b`, true)).toBe(ENTRY);
    expect(openedPreview(`a=b; ${PREVIEW_OPEN_COOKIE}=1`, false)).toBe('1');
    expect([isPreviewId(ENTRY), isPreviewId('1'), isPreviewId('')]).toEqual([true, false, false]);
    // The plain name can be set for the site by any other host under its domain.
    expect(openedPreview(`${PREVIEW_OPEN_COOKIE}=${ENTRY}`, true)).toBeNull();
    for (const cookies of ['', `${PREVIEW_OPEN_COOKIE}=`, `x${PREVIEW_OPEN_COOKIE}=1`, `a=${PREVIEW_OPEN_COOKIE}=1`, `${PREVIEW_COOKIE}=1`]) expect(openedPreview(cookies, false), cookies).toBeNull();
  });
});

describe('the mark of what was opened', () => {
  it('stands after the fragment of the path itself, and is taken off alone', () => {
    for (const [path, rest] of [['/events/x', ''], ['/events/x?y=1', ''], ['/events/x#dagskra', '#dagskra'], ['/x#a=1&b=2', '#a=1&b=2']] as const) {
      const { hash } = new URL(withPreviewMark(path, ENTRY), 'https://site.example');
      expect(readPreviewMark(hash), path).toEqual({ openedFor: ENTRY, rest });
    }
  });
  it('is nothing else that a fragment may say', () => {
    for (const hash of ['', '#', '#dagskra', '#cms-preview', '#cms-preview=', '#cms-preview=x', `#cms-preview=${ENTRY}x`, `#xcms-preview=${ENTRY}`, `#cms-preview=${ENTRY}&a=1`]) expect(readPreviewMark(hash), hash).toBeNull();
  });
});

describe('safePreviewPath and parsePreviewSecrets', () => {
  it('keeps a path with its query and hash, normalised', () => {
    expect(safePreviewPath('/events/x?y=1#z')).toBe('/events/x?y=1#z');
    expect(safePreviewPath('/a/../b')).toBe('/b');
    expect(safePreviewPath(null)).toBeNull();
    expect(safePreviewPath('/' + 'a'.repeat(3000))).toBeNull();
  });
  it('refuses a path whose normalised form is protocol-relative (security review B1)', () => {
    for (const path of ['/.//evil.example', '/%2e//evil.example', '/%2E//evil.example', '/a/..//evil.example', '/././/evil.example/x?y#z']) {
      expect(safePreviewPath(path), path).toBeNull();
    }
    // A double slash later in the path stays a path on the site.
    expect(safePreviewPath('/a//b')).toBe('/a//b');
  });
  it('parses a comma-separated list and refuses an empty entry', () => {
    expect(parsePreviewSecrets(` ${P1} , ${P2} `)).toEqual([P1, P2]);
    expect(() => parsePreviewSecrets(`${P1},`)).toThrow(/entry 2 of 2/);
    expect(() => parsePreviewSecrets('')).toThrow(/empty/);
  });
  it('refuses an entry shorter than 32 characters, naming no secret (security review B5)', () => {
    const short = 'y'.repeat(31);
    expect(() => parsePreviewSecrets(`${P1},${short}`)).toThrow(/entry 2 of 2 is shorter than 32 characters/);
    expect(() => parsePreviewSecrets(short)).not.toThrow(short);
    expect(() => parsePreviewSecrets(short)).toThrow(/entry 1 of 1/);
    expect(parsePreviewSecrets('z'.repeat(32))).toEqual(['z'.repeat(32)]);
  });
});

describe('readPreviewToken', () => {
  it('reads the cookie only in draft mode', async () => {
    const cookies = vi.fn(async () => ({ get: (name: string) => (name === PREVIEW_COOKIE ? { value: 'tok' } : undefined) }));
    expect(await readPreviewToken({ draftMode: async () => ({ isEnabled: false }), cookies })).toBeNull();
    expect(cookies).not.toHaveBeenCalled();
    expect(await readPreviewToken({ draftMode: async () => ({ isEnabled: true }), cookies })).toBe('tok');
  });
  it('draft mode without the cookie is an expired preview, never the published content', async () => {
    for (const value of [undefined, { value: '' }]) {
      const read = readPreviewToken({ draftMode: async () => ({ isEnabled: true }), cookies: async () => ({ get: () => value }) });
      await expect(read).rejects.toMatchObject({ status: 401, code: 'expired', refused: true });
    }
  });
});

describe('createCmsClient in draft mode', () => {
  const published: Bundle = { format: 1, tenant: 'demo', release: 4, generatedAt: 'x', entries: { event: [] } };
  const previewed = { ...published, entries: { event: [{ id: ENTRY }] }, preview: { entryId: ENTRY, draftVersion: 3, expiresAt: NOW + 600 } };
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
  class Ended extends Error {}
  function client(tokenValue: string | null | (() => Promise<string | null>), previewResponse: () => Response = () => json(previewed)) {
    const fetch = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.startsWith('https://cms.example/')) return previewResponse();
      return u.endsWith('current.json') ? json({ format: 1, tenant: 'demo', release: 4, bundle: 'releases/4.json', generatedAt: 'x' }) : json(published);
    });
    // As the site's redirect() does, it throws.
    const ended = vi.fn((): never => {
      throw new Ended();
    });
    const c = createCmsClient({
      deliveryBaseUrl: 'https://cdn.example/delivery',
      tenant: 'demo',
      fetch: fetch as unknown as typeof globalThis.fetch,
      preview: { cmsBaseUrl: 'https://cms.example/', token: typeof tokenValue === 'function' ? tokenValue : () => tokenValue, ended },
    });
    return { c, fetch, ended };
  }
  it('without a token reads the published release', async () => {
    const { c, fetch } = client(null);
    expect(await c.getBundle()).toEqual(published);
    expect(fetch.mock.calls.every(([u]) => !String(u).startsWith('https://cms.example'))).toBe(true);
  });
  it('with a token reads the preview endpoint with a Bearer header, no-store, and never the delivery bucket', async () => {
    const { c, fetch } = client('tok');
    expect((await c.getEntries('event')).map((e) => e.id)).toEqual([ENTRY]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('https://cms.example/api/preview/demo', { headers: { authorization: 'Bearer tok' }, cache: 'no-store', signal: expect.any(AbortSignal) });
  });
  it('says what the token opened, which for a link is not the entry the CMS answers with', async () => {
    const link = '7a1c2d3e-4f50-4617-8899-aabbccddeeff';
    const exp = Math.floor(Date.now() / 1000) + 600;
    expect((await client(token({ entry_id: link, exp })).c.getBundle()).preview).toEqual({ ...previewed.preview, openedFor: link });
    // Something it can't read says nothing, and no tab is ended by it.
    expect((await client('tok').c.getBundle()).preview).toEqual(previewed.preview);
  });
  it('marks the texts the CMS names in a preview, and never in a release that has the same fields', async () => {
    const entries = { event: [{ id: ENTRY, data: { title: 'Titill', slugLike: 'a' } }] };
    const preview = { ...previewed.preview, entryUrl: 'https://cms.example/t/demo/event/x', gaps: [], fields: [{ path: 'title', label: 'Titill' }] };
    const [shown] = await client('tok', () => json({ ...published, entries, preview })).c.getEntries<{ title: string; slugLike: string }>('event');
    expect(marksIn(shown!.data.title)).toHaveLength(1);
    expect(shown!.data.slugLike).toBe('a');
    const c = createCmsClient({ deliveryBaseUrl: 'https://cdn.example/delivery', tenant: 'demo', fetch: (async (url: string) => (String(url).endsWith('current.json') ? json({ format: 1, tenant: 'demo', release: 4, bundle: 'releases/4.json' }) : json({ ...published, entries, preview }))) as unknown as typeof globalThis.fetch });
    expect((await c.getEntries('event'))[0]!.data).toEqual({ title: 'Titill', slugLike: 'a' });
    expect(await c.getBundle()).not.toHaveProperty('preview');
  });
  it('accepts release 0 (nothing delivered yet)', async () => {
    const { c } = client('tok', () => json({ ...previewed, release: 0 }));
    expect((await c.getBundle()).release).toBe(0);
  });
  it.each([
    [401, 'invalid_token'],
    [404, 'not_found'],
    [422, 'draft_invalid'],
  ])('a refusal by the endpoint (%i %s) goes to the page that says so, and nothing published is read in its place', async (status, code) => {
    const { c, fetch, ended } = client('tok', () => json({ error: code }, status));
    await expect(c.getBundle()).rejects.toBeInstanceOf(Ended);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('an expired preview goes there without asking the CMS', async () => {
    const { c, fetch, ended } = client(async () => {
      throw new CmsPreviewError(401, 'expired');
    });
    await expect(c.getEntries('event')).rejects.toBeInstanceOf(Ended);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('a failure that may pass throws and leaves the preview: a 5xx, an answer that is not the endpoint’s, no connection', async () => {
    const cases: Array<[() => Response, object]> = [
      [() => json({ error: 'error' }, 500), { status: 500, code: 'error', refused: false }],
      [() => new Response('<html>', { status: 502 }), { status: 502, code: 'error', refused: false }],
      [() => new Response('<html>', { status: 404 }), { status: 404, code: 'error', refused: false }],
      [() => json({ error: 'rate_limited' }, 429), { status: 429, refused: false }],
      [() => { throw new TypeError('fetch failed'); }, { message: 'fetch failed' }],
    ];
    for (const [response, expected] of cases) {
      const { c, ended } = client('tok', response);
      await expect(c.getBundle()).rejects.toMatchObject(expected);
      expect(ended).not.toHaveBeenCalled();
    }
  });
  it('refuses a preview of another tenant or format', async () => {
    await expect(client('tok', () => json({ ...previewed, tenant: 'labak' })).c.getBundle()).rejects.toThrow(/tenant/);
    await expect(client('tok', () => json({ ...previewed, format: 2 })).c.getBundle()).rejects.toThrow(/format/);
    await expect(client('tok', () => json({ ...previewed, release: -1 })).c.getBundle()).rejects.toThrow(/release/);
  });
});
