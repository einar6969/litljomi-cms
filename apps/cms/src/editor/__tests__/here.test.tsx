// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HERE_MS, NoteVisit, useOthersHere, VISIT_MS } from '../here';

const USER = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const ENTRY = '00000000-0000-4000-8000-0000000000e1';
const NEXT = '00000000-0000-4000-8000-0000000000e2';

const sent: { url: string; body: Record<string, unknown>; keepalive?: boolean }[] = [];
let referrers: (string | undefined)[] = [];
let status = 200;
let others: unknown = [];
let visibility: DocumentVisibilityState = 'visible';

function Page({ entryId, version = 3 }: { entryId: string | null; version?: number }) {
  return <p>{useOthersHere({ tenantSlug: 'demo', userId: USER, entryId, version }).join() || 'nobody'}</p>;
}
let root: Root | null = null;
const said = () => document.body.textContent;
const render = (page: ReactElement) => act(async () => (root ??= createRoot(document.body.appendChild(document.createElement('div')))).render(page));
const leave = () => act(async () => (root?.unmount(), (root = null)));
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const show = (state: DocumentVisibilityState) => act(async () => {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  sent.length = 0;
  referrers = [];
  status = 200;
  others = [];
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    referrers.push(init.referrerPolicy);
    sent.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown>, keepalive: init.keepalive });
    return Response.json({ others }, { status });
  }));
});
afterEach(async () => {
  await leave();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('who else has an entry open', () => {
  it('asks as it is shown and every 30 seconds, with the version held then, and never in the address', async () => {
    others = [OTHER];
    await render(<Page entryId={ENTRY} />);
    await pass(0);
    expect(said()).toBe(OTHER);
    await render(<Page entryId={ENTRY} version={4} />);
    others = [];
    await pass(HERE_MS);
    expect(said()).toBe('nobody');
    // The page's own address names the entry, so it isn't sent along.
    expect(referrers).toEqual(['no-referrer', 'no-referrer']);
    expect(sent).toEqual([3, 4].map((version) => ({ url: '/t/demo/here', body: { user: USER, open: { id: ENTRY, version } }, keepalive: false })));
  });
  it('says nothing while hidden, and asks at once when shown', async () => {
    await render(<Page entryId={ENTRY} />);
    await pass(0);
    await show('hidden');
    await pass(HERE_MS * 4);
    expect(sent).toHaveLength(1);
    await show('visible');
    expect(sent).toHaveLength(2);
    await pass(HERE_MS);
    expect(sent).toHaveLength(3);
  });
  it('says that it was left, in a request that outlives the page, and names nobody of the last entry in the next', async () => {
    others = [OTHER];
    await render(<Page entryId={ENTRY} />);
    await pass(0);
    others = [];
    await render(<Page entryId={NEXT} />);
    expect(said()).toBe('nobody');
    await pass(0);
    await leave();
    expect(sent.filter((m) => 'close' in m.body)).toEqual([ENTRY, NEXT].map((close) => ({ url: '/t/demo/here', body: { user: USER, close }, keepalive: true })));
    await pass(HERE_MS * 3);
    expect(sent).toHaveLength(4);
  });
  it.each([
    ['the route', () => ({ status: 401 })],
    ['the proxy, which sends it to sign in', () => ({ status: 200, type: 'opaqueredirect' })],
  ])('a lost session names nobody, and the page goes on once the same editor has signed in again (%s)', async (_, lost) => {
    others = [OTHER];
    await render(<Page entryId={ENTRY} />);
    await pass(0);
    vi.mocked(fetch).mockResolvedValueOnce({ ...lost(), json: async () => ({ others: [OTHER] }) } as unknown as Response);
    await pass(HERE_MS);
    expect(said()).toBe('nobody');
    await pass(HERE_MS);
    expect(said()).toBe(OTHER);
  });
  it('a failure names nobody and is tried again; an entry that is gone is not', async () => {
    others = [OTHER];
    await render(<Page entryId={ENTRY} />);
    await pass(0);
    status = 500;
    await pass(HERE_MS);
    expect(said()).toBe('nobody');
    status = 404;
    await pass(HERE_MS);
    expect(sent).toHaveLength(3);
    await pass(HERE_MS * 3);
    await show('visible');
    expect(sent).toHaveLength(3);
  });
  it('a new entry that is not made says nothing', async () => {
    await render(<Page entryId={null} />);
    await pass(HERE_MS);
    expect(sent).toEqual([]);
  });
});

it('a page that shows no entry notes the visit once, and again when it is shown much later', async () => {
  await render(<NoteVisit tenantSlug="demo" userId={USER} />);
  await show('visible');
  expect(sent.map((m) => m.body)).toEqual([{ user: USER }]);
  await pass(VISIT_MS);
  await show('visible');
  expect(sent).toHaveLength(2);
});
