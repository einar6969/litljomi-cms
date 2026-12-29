import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadReferenceOptions } from '../form/reference-loader';

const OPTIONS = [{ id: '00000000-0000-4000-8000-0000000000a1', type: 'event', title: 'Tónleikar', status: 'published', slug: 'tonleikar', detail: null, media: null }];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let answer: () => Response | Promise<Response>;
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => answer());

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  answer = () => json({ options: OPTIONS, truncated: false });
});
afterEach(() => vi.unstubAllGlobals());

describe('loadReferenceOptions', () => {
  it("reads the tenant's reference-options route with a plain same-origin request", async () => {
    await expect(loadReferenceOptions('acme', ['event', 'news'])).resolves.toEqual({ ok: true, options: OPTIONS, truncated: false, facets: [] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe('/t/acme/reference-options?types=event,news');
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
  });

  it('asks for a search, a page or ids in the address', async () => {
    await loadReferenceOptions('acme', ['event'], { q: 'höfn & 1', facet: 'Hönnun', page: 2 });
    await loadReferenceOptions('acme', ['event'], { q: '', facet: '', page: 1 });
    await loadReferenceOptions('acme', ['event'], { ids: ['a', 'b'] });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `/t/acme/reference-options?types=event&q=h%C3%B6fn+%26+1&facet=H%C3%B6nnun&page=2`,
      '/t/acme/reference-options?types=event',
      '/t/acme/reference-options?types=event&ids=a%2Cb',
    ]);
  });

  it('shares one request among fields that ask for the same types at once, and reads again afterwards', async () => {
    const [a, b, other] = await Promise.all([loadReferenceOptions('acme', ['event']), loadReferenceOptions('acme', ['event']), loadReferenceOptions('acme', ['news'])]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(a).toBe(b);
    expect(other).toMatchObject({ ok: true });
    await loadReferenceOptions('acme', ['event']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('passes on the labels a visual picker can narrow by, and drops what is not one', async () => {
    answer = () => json({ options: OPTIONS, truncated: false, facets: ['Hönnun', 7, null] });
    await expect(loadReferenceOptions('acme', ['event'])).resolves.toMatchObject({ ok: true, facets: ['Hönnun'] });
  });

  it('answers auth for 401 or a redirect to the sign-in page, and the generic error for anything else', async () => {
    answer = () => json({ error: 'auth' }, 401);
    await expect(loadReferenceOptions('acme', ['event'])).resolves.toEqual({ ok: false, code: 'auth' });
    answer = () => Object.defineProperties(new Response(null), { type: { value: 'opaqueredirect' }, status: { value: 0 } });
    await expect(loadReferenceOptions('acme', ['event'])).resolves.toEqual({ ok: false, code: 'auth' });
    for (const respond of [() => json({ error: 'not_found' }, 404), () => json({ error: 'error' }, 500), () => json({ options: 'x', truncated: false }), () => json(null), () => new Response('<html>')]) {
      answer = respond;
      await expect(loadReferenceOptions('acme', ['event'])).resolves.toEqual({ ok: false, code: 'error' });
    }
    answer = () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(loadReferenceOptions('acme', ['event'])).resolves.toEqual({ ok: false, code: 'error' });
  });

  it('answers invalid for no types, and sends nothing', async () => {
    await expect(loadReferenceOptions('acme', [])).resolves.toEqual({ ok: false, code: 'invalid' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
