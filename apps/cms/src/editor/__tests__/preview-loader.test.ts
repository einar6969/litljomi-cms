import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAssetPreview } from '../media/preview-loader';

// The form's images ask for their previews through one request to the tenant's previews route, not
// one server action each (Next.js sends actions one at a time, and saves wait in the same queue).

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const preview = (n: number, over: Record<string, unknown> = {}) => ({ url: `https://signed/${n}?token=${++tokens}`, thumbnail: true, defaultAlt: null, focalX: null, focalY: null, ...over });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const idsOf = (url: string) => new URL(url, 'http://cms.test').searchParams.get('ids')!.split(',');

let tokens = 0;
/** Answers a request for the given ids. */
let answer: (ids: string[], url: string) => Response | Promise<Response>;
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => answer(idsOf(url), url));
const requests = () => fetchMock.mock.calls.map(([url]) => url);

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  answer = (ids) => json(Object.fromEntries(ids.map((i) => [i, preview(Number(i.slice(-4)))])));
});
afterEach(async () => {
  await vi.runAllTimersAsync();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('loadAssetPreview', () => {
  it('sends every file asked for in the same moment in one same-origin request, and answers each', async () => {
    answer = (ids) => json(Object.fromEntries(ids.map((i) => [i, preview(Number(i.slice(-4)), i === id(2) ? { defaultAlt: 'Brauð', focalX: 0.2, focalY: 0.3, width: 1600, height: 900 } : i === id(3) ? { width: 'wide', height: -1 } : {})])));
    const asked = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => loadAssetPreview('acme', id(n)));
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    const results = await Promise.all(asked);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requests()).toEqual([`/t/acme/assets/previews?ids=${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(id).join(',')}`]);
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'manual' });
    // An answer without a size (a server of before) is a preview all the same, with no word on the size.
    expect(results[0]).toEqual({ ok: true, url: expect.stringContaining('https://signed/1?'), thumbnail: true, defaultAlt: null, focalX: null, focalY: null });
    // MD-13: the file's own size in pixels comes with its preview; what is no size is left out.
    expect(results[1]).toMatchObject({ ok: true, defaultAlt: 'Brauð', focalX: 0.2, focalY: 0.3, width: 1600, height: 900 });
    expect(results[2]!.ok).toBe(true);
    expect(results[2]).not.toHaveProperty('width');
    expect(results[2]).not.toHaveProperty('height');
    expect(results.every((r) => r.ok)).toBe(true);
  });

  // MD-06: the file's own caption, which an image in a text is compared with when it is replaced.
  it("answers the file's own caption where the route gives it, and says nothing of it where the route does not", async () => {
    answer = (ids) => json(Object.fromEntries(ids.map((i) => [i, preview(1, i === id(1) ? { caption: 'Nýbakað' } : i === id(2) ? { caption: null } : i === id(3) ? { caption: 7 } : {})])));
    const asked = [1, 2, 3, 4].map((n) => loadAssetPreview('acme', id(n)));
    await vi.runAllTimersAsync();
    const results = await Promise.all(asked);
    expect(results[0]).toMatchObject({ ok: true, caption: 'Nýbakað' });
    expect(results[1]).toMatchObject({ ok: true, caption: null });
    // Not a caption, or none in the answer (a server of before): the preview is one all the same, with no word on the caption.
    for (const unknown of results.slice(2)) {
      expect(unknown.ok).toBe(true);
      expect(unknown).not.toHaveProperty('caption');
    }
  });

  it('asks for a file once when several fields show it, and answers them all', async () => {
    const asked = [loadAssetPreview('acme', id(1)), loadAssetPreview('acme', id(1)), loadAssetPreview('acme', id(2))];
    await vi.runAllTimersAsync();
    const [a, b] = await Promise.all(asked);
    expect(requests()).toEqual([`/t/acme/assets/previews?ids=${id(1)},${id(2)}`]);
    expect(a).toEqual(b);
  });

  it('answers the generic error for a file the answer leaves out, or whose answer is not a preview', async () => {
    answer = () => json({ [id(1)]: preview(1), [id(3)]: { url: 7, thumbnail: true }, [id(4)]: null });
    const asked = [1, 2, 3, 4].map((n) => loadAssetPreview('acme', id(n)));
    await vi.runAllTimersAsync();
    const results = await Promise.all(asked);
    expect(results[0]).toMatchObject({ ok: true });
    expect(results.slice(1)).toEqual([
      { ok: false, code: 'error' },
      { ok: false, code: 'error' },
      { ok: false, code: 'error' },
    ]);
  });

  it('never takes a property of the answer that is not the file (a name every object has)', async () => {
    answer = () => json({});
    const asked = loadAssetPreview('acme', id(1));
    await vi.runAllTimersAsync();
    await expect(asked).resolves.toEqual({ ok: false, code: 'error' });
  });

  it('answers auth to every file when the route says 401, or the proxy redirects to the sign-in page', async () => {
    answer = () => json({ error: 'auth' }, 401);
    let asked = [loadAssetPreview('acme', id(1)), loadAssetPreview('acme', id(2))];
    await vi.runAllTimersAsync();
    expect(await Promise.all(asked)).toEqual([
      { ok: false, code: 'auth' },
      { ok: false, code: 'auth' },
    ]);
    // What `redirect: 'manual'` gives the page for a redirect: an opaque answer with status 0.
    answer = () => Object.defineProperties(new Response(null), { type: { value: 'opaqueredirect' }, status: { value: 0 } });
    asked = [loadAssetPreview('acme', id(1))];
    await vi.runAllTimersAsync();
    expect(await Promise.all(asked)).toEqual([{ ok: false, code: 'auth' }]);
  });

  it.each([
    ['404', () => json({ error: 'not_found' }, 404)],
    ['500', () => json({ error: 'error' }, 500)],
    ['an answer that is not JSON', () => new Response('<html>', { status: 200 })],
    ['an answer that is not a map', () => json(null)],
    [
      'a failed request',
      () => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])('answers the generic error for %s, and never rejects', async (_name, respond) => {
    answer = respond;
    const asked = [loadAssetPreview('acme', id(1)), loadAssetPreview('acme', id(2))];
    await vi.runAllTimersAsync();
    expect(await Promise.all(asked)).toEqual([
      { ok: false, code: 'error' },
      { ok: false, code: 'error' },
    ]);
  });

  it('splits more than 50 files into requests of at most 50', async () => {
    const asked = Array.from({ length: 120 }, (_, i) => loadAssetPreview('acme', id(i + 1)));
    await vi.runAllTimersAsync();
    const results = await Promise.all(asked);
    expect(requests().map((url) => idsOf(url).length)).toEqual([50, 50, 20]);
    expect(requests().flatMap(idsOf)).toEqual(Array.from({ length: 120 }, (_, i) => id(i + 1)));
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it('keeps a failed part from the others', async () => {
    answer = (ids) => (ids.includes(id(1)) ? json({ error: 'error' }, 500) : json(Object.fromEntries(ids.map((i) => [i, preview(1)]))));
    const asked = Array.from({ length: 51 }, (_, i) => loadAssetPreview('acme', id(i + 1)));
    await vi.runAllTimersAsync();
    const results = await Promise.all(asked);
    expect(results.slice(0, 50).every((r) => !r.ok)).toBe(true);
    expect(results[50]).toMatchObject({ ok: true });
  });

  it('signs anew on a later ask: nothing is kept from an earlier answer', async () => {
    const first = loadAssetPreview('acme', id(1));
    await vi.runAllTimersAsync();
    const again = loadAssetPreview('acme', id(1));
    await vi.runAllTimersAsync();
    const [a, b] = await Promise.all([first, again]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(a.ok && b.ok && a.url !== b.url).toBe(true);
  });

  it('asks again while an earlier request for the same file is still out', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    answer = async (ids) => {
      if (fetchMock.mock.calls.length === 1) await held;
      return json(Object.fromEntries(ids.map((i) => [i, preview(1)])));
    };
    const first = loadAssetPreview('acme', id(1));
    await vi.advanceTimersByTimeAsync(20);
    const again = loadAssetPreview('acme', id(1));
    await vi.advanceTimersByTimeAsync(20);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    release();
    expect((await first).ok && (await again).ok).toBe(true);
  });

  it("sends each tenant's files to its own route, with the slug encoded", async () => {
    const asked = [loadAssetPreview('acme', id(1)), loadAssetPreview('a/b', id(2))];
    await vi.runAllTimersAsync();
    await Promise.all(asked);
    expect(requests()).toEqual([`/t/acme/assets/previews?ids=${id(1)}`, `/t/a%2Fb/assets/previews?ids=${id(2)}`]);
  });

  it('answers invalid for an id of another form, and sends nothing', async () => {
    await expect(loadAssetPreview('acme', 'x,y')).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(loadAssetPreview('acme', `${id(1)}&ids=${id(2)}`)).resolves.toEqual({ ok: false, code: 'invalid' });
    await vi.runAllTimersAsync();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
