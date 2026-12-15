// The delivery read timeout (spec §7.3, "Independence from the CMS"). A read that storage never
// answers, or answers with headers and then a body that never ends, rejects with CmsTimeoutError
// after CMS_READ_TIMEOUT_MS, so the site's render fails and Next.js keeps the page it had. The timer
// races the fetch rather than relying on the abort signal alone: Next.js drops `signal` on the fetch
// it makes to refresh a stale cache entry (patch-fetch.js, `doOriginalFetch(isStale)`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CMS_READ_TIMEOUT_MS, CmsTimeoutError, createCmsClient, type Bundle, type Pointer } from '../index.ts';

const POINTER_URL = 'https://cdn.example/delivery/t/current.json';
const BUNDLE_URL = 'https://cdn.example/delivery/t/releases/5.json';
const PREVIEW_URL = 'https://cms.example/api/preview/t';
const bundle: Bundle = { format: 1, tenant: 't', release: 5, generatedAt: 'x', entries: { news: [] } };
const pointer: Pointer = { format: 1, tenant: 't', release: 5, bundle: 'releases/5.json', generatedAt: 'x' };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

type Init = RequestInit & { next?: unknown };
type Responder = (url: string, init: Init) => Promise<Response>;

/**
 * A response whose headers have arrived and whose body sends `first` and then never ends. Given the
 * request's signal, the body errors when it aborts, as a real fetch's body does.
 */
function hangingBody(first = '{"format":1,', signal?: AbortSignal | null): { response: Response; errored: () => boolean } {
  let errored = false;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(first));
      signal?.addEventListener('abort', () => {
        errored = true;
        c.error(signal.reason);
      });
    },
  });
  return { response: new Response(body, { status: 200 }), errored: () => errored };
}

/** A promise that settles only when `signal` aborts, as a real fetch does; `ignoreSignal` never settles (Next.js's stale refetch). */
function pending(init: Init, o: { ignoreSignal?: boolean } = {}): Promise<Response> {
  return new Promise((_, reject) => {
    if (o.ignoreSignal) return;
    init.signal?.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')));
  });
}

function setup(o: { pointer?: Responder; bundle?: Responder; preview?: Responder; token?: string | null; readTimeoutMs?: number } = {}) {
  const fetch = vi.fn(async (url: string | URL | Request, init?: Init) => {
    const u = String(url);
    const i = init ?? {};
    if (u === POINTER_URL) return (o.pointer ?? (async () => json(pointer)))(u, i);
    if (u === BUNDLE_URL) return (o.bundle ?? (async () => json(bundle)))(u, i);
    if (u === PREVIEW_URL) return (o.preview ?? (async () => json(bundle)))(u, i);
    throw new Error(`unexpected URL ${u}`);
  });
  const client = createCmsClient({
    deliveryBaseUrl: 'https://cdn.example/delivery',
    tenant: 't',
    fetch: fetch as unknown as typeof globalThis.fetch,
    ...(o.token !== undefined ? { preview: { cmsBaseUrl: 'https://cms.example', token: () => o.token ?? null, ended: () => { throw new Error('ended'); } } } : {}),
    ...(o.readTimeoutMs !== undefined ? { readTimeoutMs: o.readTimeoutMs } : {}),
  });
  const signalOf = (n: number) => (fetch.mock.calls[n]?.[1] as Init | undefined)?.signal ?? undefined;
  return { fetch, client, signalOf };
}

/** Starts `p`, records how it settles without an unhandled rejection, and returns a reader. */
function track<T>(p: Promise<T>) {
  const state: { settled: boolean; value?: T; error?: unknown } = { settled: false };
  p.then(
    (value) => Object.assign(state, { settled: true, value }),
    (error: unknown) => Object.assign(state, { settled: true, error }),
  );
  return state;
}

describe('delivery read timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is about 10 seconds', () => {
    expect(CMS_READ_TIMEOUT_MS).toBe(10_000);
  });

  it('a pointer read that never settles rejects with CmsTimeoutError at the timeout, and aborts the request', async () => {
    const { client, fetch, signalOf } = setup({ pointer: async (_u, init) => pending(init) });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS - 1);
    expect(r.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.settled).toBe(true);
    expect(r.error).toBeInstanceOf(CmsTimeoutError);
    expect(r.error).toBeInstanceOf(Error);
    expect((r.error as CmsTimeoutError).name).toBe('CmsTimeoutError');
    expect((r.error as CmsTimeoutError).url).toBe(POINTER_URL);
    expect((r.error as CmsTimeoutError).timeoutMs).toBe(CMS_READ_TIMEOUT_MS);
    expect((r.error as Error).message).toMatch(/^cms: /);
    expect(signalOf(0)?.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1); // the bundle is never read
    expect(vi.getTimerCount()).toBe(0);
  });

  it('times out a fetch that ignores its signal (Next.js drops it on a stale refetch)', async () => {
    const { client } = setup({ pointer: async (_u, init) => pending(init, { ignoreSignal: true }) });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS);
    expect(r.error).toBeInstanceOf(CmsTimeoutError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a read that settles just before the timeout succeeds unchanged', async () => {
    const { client } = setup({
      pointer: () => new Promise((resolve) => setTimeout(() => resolve(json(pointer)), CMS_READ_TIMEOUT_MS - 1)),
    });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS - 1);
    expect(r.error).toBeUndefined();
    expect(r.value).toEqual(bundle);
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS * 2);
    expect(r.error).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives each read its own timeout: a slow pointer and a slow bundle each under it succeed', async () => {
    const late = (v: unknown) => () => new Promise<Response>((resolve) => setTimeout(() => resolve(json(v)), CMS_READ_TIMEOUT_MS - 100));
    const { client } = setup({ pointer: late(pointer), bundle: late(bundle) });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(2 * CMS_READ_TIMEOUT_MS);
    expect(r.error).toBeUndefined();
    expect(r.value).toEqual(bundle);
  });

  it('a slow body (headers arrive, the body never ends) times out, and the abort reaches the body', async () => {
    let body: ReturnType<typeof hangingBody> | undefined;
    const { client, signalOf } = setup({ pointer: async (_u, init) => (body = hangingBody(undefined, init.signal)).response });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS - 1);
    expect(r.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.error).toBeInstanceOf(CmsTimeoutError);
    expect(r.value).toBeUndefined();
    expect(signalOf(0)?.aborted).toBe(true);
    expect(body?.errored()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a slow body times out even when the fetch ignores its signal', async () => {
    const { client } = setup({ pointer: async () => hangingBody().response });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS);
    expect(r.error).toBeInstanceOf(CmsTimeoutError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a bundle read that hangs after a good pointer times out; nothing is returned', async () => {
    const body = hangingBody('{"format":1,"tenant":"t","release":5,"entries":{"news":[');
    const { client, signalOf } = setup({ bundle: async () => body.response });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS);
    expect(r.error).toBeInstanceOf(CmsTimeoutError);
    expect((r.error as CmsTimeoutError).url).toBe(BUNDLE_URL);
    expect(r.value).toBeUndefined();
    expect(signalOf(1)?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('getEntries and getEntry reject on a timeout rather than answering empty or null', async () => {
    const { client } = setup({ pointer: async (_u, init) => pending(init) });
    const entries = track(client.getEntries('news'));
    const entry = track(client.getEntry('news', 'a'));
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS);
    expect(entries.error).toBeInstanceOf(CmsTimeoutError);
    expect(entries.value).toBeUndefined();
    expect(entry.error).toBeInstanceOf(CmsTimeoutError);
    expect(entry.value).toBeUndefined();
  });

  it('a fetch that rejects on abort after the timeout surfaces the timeout, not an AbortError', async () => {
    const { client } = setup({ pointer: async (_u, init) => pending(init) });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS);
    await vi.runAllTimersAsync();
    expect(r.error).toBeInstanceOf(CmsTimeoutError);
  });

  it('a 5xx rejects at once with a plain read error, cancels its body and clears its timer', async () => {
    let cancelled = false;
    const failing = () =>
      Promise.resolve(
        new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('upstream')), cancel: () => void (cancelled = true) }), { status: 503 }),
      );
    for (const which of ['pointer', 'bundle'] as const) {
      cancelled = false;
      const { client } = setup({ [which]: failing });
      const r = track(client.getBundle());
      await vi.advanceTimersByTimeAsync(0);
      expect(r.settled).toBe(true);
      expect(r.value).toBeUndefined();
      expect(r.error).not.toBeInstanceOf(CmsTimeoutError);
      expect((r.error as Error).message).toMatch(/responded 503/);
      expect(cancelled).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it('a malformed or truncated body rejects; nothing is returned as data', async () => {
    const bodies = ['', '{"format":1,"tenant":"t","rel', 'null', '{}', '[]', '<html>503</html>'];
    for (const which of ['pointer', 'bundle'] as const) {
      for (const text of bodies) {
        const { client } = setup({ [which]: async () => new Response(text, { status: 200 }) });
        const r = track(client.getBundle());
        await vi.advanceTimersByTimeAsync(0);
        expect(r.settled, `${which} ${JSON.stringify(text)}`).toBe(true);
        expect(r.value, `${which} ${JSON.stringify(text)}`).toBeUndefined();
        expect(r.error, `${which} ${JSON.stringify(text)}`).toBeInstanceOf(Error);
        expect(vi.getTimerCount()).toBe(0);
      }
    }
  });

  it('a successful read is unchanged: the same caching options, plus a signal; no timer is left', async () => {
    const { client, fetch } = setup();
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(0);
    expect(r.value).toEqual(bundle);
    expect(fetch).toHaveBeenNthCalledWith(1, POINTER_URL, { next: { tags: ['cms'], revalidate: 3600 }, signal: expect.any(AbortSignal) });
    expect(fetch).toHaveBeenNthCalledWith(2, BUNDLE_URL, { cache: 'force-cache', signal: expect.any(AbortSignal) });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('readTimeoutMs overrides the timeout', async () => {
    const { client } = setup({ readTimeoutMs: 500, pointer: async (_u, init) => pending(init) });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(499);
    expect(r.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.error).toBeInstanceOf(CmsTimeoutError);
    expect((r.error as CmsTimeoutError).timeoutMs).toBe(500);
  });

  it('refuses a readTimeoutMs that is not a positive number of milliseconds a timer can hold', () => {
    for (const readTimeoutMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31, 1.5]) {
      expect(() => createCmsClient({ deliveryBaseUrl: 'https://x', tenant: 't', readTimeoutMs }), String(readTimeoutMs)).toThrow(/readTimeoutMs/);
    }
  });

  it('the preview read (draft mode) has the same timeout, body included', async () => {
    const hung = setup({ token: 'tok', preview: async (_u, init) => pending(init) });
    const a = track(hung.client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS);
    expect(a.error).toBeInstanceOf(CmsTimeoutError);
    expect((a.error as CmsTimeoutError).url).toBe(PREVIEW_URL);
    expect(hung.signalOf(0)?.aborted).toBe(true);

    const slow = setup({ token: 'tok', preview: async () => hangingBody().response });
    const b = track(slow.client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS);
    expect(b.error).toBeInstanceOf(CmsTimeoutError);

    // A refusal's error body is read under the same timer.
    const refused = setup({ token: 'tok', preview: async () => new Response(hangingBody('{"error":').response.body, { status: 401 }) });
    const c = track(refused.client.getBundle());
    await vi.advanceTimersByTimeAsync(CMS_READ_TIMEOUT_MS);
    expect(c.error).toBeInstanceOf(CmsTimeoutError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a successful preview read keeps its options, plus a signal', async () => {
    const { client, fetch } = setup({ token: 'tok' });
    const r = track(client.getBundle());
    await vi.advanceTimersByTimeAsync(0);
    expect(r.value).toEqual(bundle);
    expect(fetch).toHaveBeenCalledWith(PREVIEW_URL, { headers: { authorization: 'Bearer tok' }, cache: 'no-store', signal: expect.any(AbortSignal) });
    expect(vi.getTimerCount()).toBe(0);
  });
});
