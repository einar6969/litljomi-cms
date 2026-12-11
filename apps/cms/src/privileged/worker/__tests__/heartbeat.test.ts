// The sweep's heartbeat (§8.4) against a fake fetch and, for the time limit, a real local server.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEARTBEAT_TIMEOUT_MS, sendHeartbeat } from '../heartbeat';

const SECRET = '3f1d7c52-9a5e-4f0c-8a5c-not-a-real-one';
const URL_ = `https://heartbeat.test/${SECRET}`;
const production = { VERCEL_ENV: 'production', CMS_HEARTBEAT_URL: URL_ };

const fetchMock = vi.fn<typeof fetch>();
const logs: unknown[][] = [];
beforeEach(() => {
  logs.length = 0;
  fetchMock.mockReset().mockResolvedValue(new Response('OK'));
  vi.stubGlobal('fetch', fetchMock);
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args));
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
/** Everything logged, with errors and their causes written out. */
const logged = () => logs.flat().map((v) => (v instanceof Error ? `${v.stack} ${String(v.cause)}` : typeof v === 'string' ? v : JSON.stringify(v))).join('\n');

describe('sendHeartbeat', () => {
  it('calls the address once, following no redirect and with a time limit, and logs nothing', async () => {
    expect(await sendHeartbeat(production)).toBe('sent');
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(URL_);
    expect(init).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'manual', signal: expect.any(AbortSignal) });
    expect(init!.body).toBeUndefined();
    expect(logs).toEqual([]);
    expect(HEARTBEAT_TIMEOUT_MS).toBe(3_000);
  });

  it.each([
    ['in a preview deployment', { ...production, VERCEL_ENV: 'preview' }],
    ['in development', { ...production, VERCEL_ENV: 'development' }],
    ['outside Vercel', { CMS_HEARTBEAT_URL: URL_ }],
    ['with no address', { VERCEL_ENV: 'production' }],
    ['with an empty address', { VERCEL_ENV: 'production', CMS_HEARTBEAT_URL: ' ' }],
  ])('is off %s', async (_label, env) => {
    expect(await sendHeartbeat(env)).toBe('off');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logs).toEqual([]);
  });

  it.each([
    ['not an address', SECRET],
    ['not https', `http://heartbeat.test/${SECRET}`],
  ])('refuses a value that is %s, without showing it', async (_label, value) => {
    expect(await sendHeartbeat({ ...production, CMS_HEARTBEAT_URL: value })).toBe('failed');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logged()).toContain('CMS_HEARTBEAT_URL');
    expect(logged()).not.toContain(SECRET);
  });

  it.each([
    ['a refusal', async () => new Response('no such check', { status: 404 }), 'HTTP 404'],
    ['a redirect', async () => new Response(null, { status: 302, headers: { location: `https://elsewhere.test/${SECRET}` } }), 'HTTP 302'],
    ['a failed connection', async () => Promise.reject(new TypeError('fetch failed', { cause: new Error(`connect ECONNREFUSED ${URL_}`) })), 'the call failed'],
    ['an error quoting the address', async () => Promise.reject(new Error(`bad ${URL_}`)), 'the call failed'],
  ])('reports %s in one line without the address, and does not throw', async (_label, answer, reason) => {
    fetchMock.mockImplementation(answer);
    expect(await sendHeartbeat(production)).toBe('failed');
    expect(logs).toEqual([[`[cms-worker] heartbeat not sent: ${reason}`]]);
    expect(logged()).not.toContain(SECRET);
  });

  it('gives up on a service that never answers', async () => {
    vi.unstubAllGlobals();
    const server = createServer(() => {});
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const real = globalThis.fetch;
    const port = (server.address() as AddressInfo).port;
    // The address must be https, so the fake only changes where the call goes.
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => real(`http://127.0.0.1:${port}/`, init));
    try {
      const start = performance.now();
      expect(await sendHeartbeat(production, 100)).toBe('failed');
      expect(performance.now() - start).toBeLessThan(2_000);
      expect(logs).toEqual([['[cms-worker] heartbeat not sent: no answer within 100 ms']]);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
