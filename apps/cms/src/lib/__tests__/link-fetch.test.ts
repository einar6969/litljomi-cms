import { afterEach, describe, expect, it, vi } from 'vitest';
import { postByLink } from '../link-fetch';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('postByLink', () => {
  it('without a limit asks as it always has, with no signal', async () => {
    const fetching = vi.fn(async (_path: string, _init: RequestInit) => Response.json({ a: 1 }));
    vi.stubGlobal('fetch', fetching);
    expect(await postByLink('/api/x', { key: 'k' })).toEqual({ status: 200, body: { a: 1 } });
    expect(fetching.mock.calls).toEqual([['/api/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"key":"k"}', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }]]);
  });

  it('with one gives up when it has passed, as when no answer comes', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_path: string, { signal }: RequestInit) => new Promise((_done, fail) => signal!.addEventListener('abort', () => fail(new Error('aborted')))));
    const answer = postByLink('/api/x', {}, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await answer).toEqual({ status: 0, body: null });
  });
});
