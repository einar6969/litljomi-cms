// The order check (order-check.ts; decision 107; docs/plans/publishing-architecture.md, section 3.1):
// every case the plan lists, on the pages a site would serve, and which types' order a release opens
// a proof for.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModuleManifest, ReleaseView } from '@litljomi/cms-schema';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import { changedOrders, checkOrder, declaredOrder, runOrderChecks, samePages } from '../order-check';
import { entryMarker, html, startFakeSite, type FakeSite } from './fake-site';

const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((x) => `${x.repeat(8)}-1111-4111-8111-111111111111`) as [string, string, string, string];
const NEWS = '11111111-2222-4222-8222-222222222222';
const GONE = '99999999-9999-4999-8999-999999999999';

const mark = (...ids: string[]) => ids.map((id) => entryMarker(id, `h-${id}`)).join('');
const page = (body: string, status = 200) => ({ status, body: html('', body) });
const release = { ofType: new Set([A, B, C, D]), inRelease: new Set([A, B, C, D, NEWS]) };
const check = (fetched: { status: number; body: string | null; error?: string }, ids: string[]) => checkOrder(fetched, ids, release);

describe('checkOrder', () => {
  it('passes on the exact sequence', () => {
    expect(check(page(mark(A, B, C, D)), [A, B, C, D])).toEqual({ pass: true, reason: '' });
  });

  it('passes on a declared partial list and on a declared page of a paged list, which are exact sequences too', () => {
    expect(check(page(mark(C, A)), [C, A]).pass).toBe(true); // the first two of four
    expect(check(page(mark(B, D)), [B, D]).pass).toBe(true); // page 2 of [C, A, B, D]
    // ... and the same page fails when it lists the rest as well.
    expect(check(page(mark(C, A, B, D)), [C, A])).toEqual({ pass: false, reason: 'entry_extra' });
  });

  it('fails when an entry is missing, when one too many of the type is there, and when two are swapped', () => {
    expect(check(page(mark(A, C)), [A, B, C])).toEqual({ pass: false, reason: 'entry_missing' });
    expect(check(page(mark(A, B, C, D)), [A, B, C])).toEqual({ pass: false, reason: 'entry_extra' });
    expect(check(page(mark(A, C, B)), [A, B, C])).toEqual({ pass: false, reason: 'order_differs' });
    // One entry in another's place: both missing and extra, and never a pass.
    expect(check(page(mark(A, D)), [A, B]).pass).toBe(false);
  });

  it('reads the markers of the type’s entries only', () => {
    expect(check(page(mark(NEWS, A) + mark(NEWS) + mark(B) + mark(NEWS)), [A, B])).toEqual({ pass: true, reason: '' });
  });

  it('counts repeats of one id directly after each other once, and fails on the same id anywhere else twice', () => {
    expect(check(page(mark(A, A, B, B, B)), [A, B])).toEqual({ pass: true, reason: '' });
    // Markers of other types between them are not read, so these are still directly after each other.
    expect(check(page(mark(A, NEWS, A, B)), [A, B]).pass).toBe(true);
    expect(check(page(mark(A, B, A)), [A, B])).toEqual({ pass: false, reason: 'entry_repeated' });
    expect(check(page(mark(A, B, A)), [A, B, A])).toEqual({ pass: false, reason: 'entry_repeated' });
  });

  it('fails on a marker whose entry the release does not hold at all: the page was built from another one', () => {
    expect(check(page(mark(A, GONE, B)), [A, B])).toEqual({ pass: false, reason: 'unknown_entry' });
  });

  it('counts a marker without a hash: it still shows the entry', () => {
    expect(check(page(mark(A) + `<span hidden data-cms-entry="${B}"></span>`), [A, B]).pass).toBe(true);
    expect(check(page(mark(A) + `<span hidden data-cms-entry="${B}"></span>`), [A]).pass).toBe(false);
  });

  it('fails when the scan did not reach the end of the page, whatever it found before', () => {
    expect(checkOrder({ status: 200, body: `<main>${mark(A, B)}<!-- never closed` }, [A, B], release)).toEqual({ pass: false, reason: 'scan_incomplete' });
  });

  it('fails on a page that is not 200, also one that shows the sequence, and on a page that could not be read', () => {
    for (const status of [404, 500, 308]) expect(check(page(mark(A, B), status), [A, B])).toEqual({ pass: false, reason: `status ${status}` });
    expect(check({ status: 0, body: null, error: 'fetch_failed' }, [])).toEqual({ pass: false, reason: 'fetch_failed' });
    expect(check({ status: 200, body: null, error: 'too_large' }, [])).toEqual({ pass: false, reason: 'too_large' });
  });

  it('an empty sequence passes only on a page with none of the type', () => {
    expect(check(page(mark(NEWS)), []).pass).toBe(true);
    expect(check(page(mark(A)), [])).toEqual({ pass: false, reason: 'entry_extra' });
  });
});

const entry = (id: string): BundleEntry => ({
  id,
  revisionId: `r-${id}`,
  contentHash: `h-${id}`,
  slug: null,
  title: id,
  sortAt: null,
  firstPublishedAt: 'x',
  lastPublishedAt: 'x',
  schemaVersion: 1,
  data: {},
});
const bundle = (number: number, partners: string[], news: string[] = [NEWS]): Bundle => ({
  format: 1,
  tenant: 'prufa',
  release: number,
  generatedAt: 'x',
  entries: { partner: partners.map(entry), news: news.map(entry) },
});
const moduleWith = (ordered: ((r: ReleaseView) => Array<{ path: string; ids: string[] }>) | undefined, manual = true): ModuleManifest =>
  ({
    tenant: 'prufa',
    types: [
      { name: 'partner', orderBy: manual ? 'manual' : 'title' },
      { name: 'news', orderBy: 'date' },
    ],
    site: { partner: { checks: () => [], ...(ordered ? { ordered } : {}) }, news: { checks: () => [] } },
  }) as unknown as ModuleManifest;
const listed = (r: ReleaseView) => [{ path: '/partners', ids: r.entries('partner').map((e) => e.id) }];
const firstTwo = (r: ReleaseView) => [{ path: '/', ids: r.entries('partner').slice(0, 2).map((e) => e.id) }];

describe('changedOrders', () => {
  it('lists a type whose declared sequences differ from the previous release’s, with the new ones', () => {
    expect(changedOrders(moduleWith(listed), bundle(2, [B, A]), bundle(1, [A, B]))).toEqual([{ type: 'partner', pages: [{ path: '/partners', ids: [B, A] }] }]);
    // An entry added or withdrawn changes the sequence as a move does.
    expect(changedOrders(moduleWith(listed), bundle(2, [A]), bundle(1, [A, B]))).toEqual([{ type: 'partner', pages: [{ path: '/partners', ids: [A] }] }]);
    expect(changedOrders(moduleWith(listed), bundle(1, [A]), null)).toEqual([{ type: 'partner', pages: [{ path: '/partners', ids: [A] }] }]);
  });

  it('lists nothing when they are the same, also when the order changed past what the pages show', () => {
    expect(changedOrders(moduleWith(listed), bundle(2, [A, B]), bundle(1, [A, B]))).toEqual([]);
    expect(changedOrders(moduleWith(firstTwo), bundle(2, [A, B, D, C]), bundle(1, [A, B, C, D]))).toEqual([]);
    expect(changedOrders(moduleWith(firstTwo), bundle(2, [B, A, C, D]), bundle(1, [A, B, C, D]))).toHaveLength(1);
  });

  it('lists nothing for a type that declares no ordered page, or is not ordered by hand', () => {
    expect(changedOrders(moduleWith(undefined), bundle(2, [B, A]), bundle(1, [A, B]))).toEqual([]);
    expect(changedOrders(moduleWith(listed, false), bundle(2, [B, A]), bundle(1, [A, B]))).toEqual([]);
    expect(declaredOrder(moduleWith(undefined), 'partner', bundle(2, [B, A]))).toBeNull();
  });

  it('a module that throws for one type is logged and leaves that type out; nothing else is affected', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = moduleWith(() => {
      throw new Error('module bug');
    });
    expect(changedOrders(broken, bundle(2, [B, A]), bundle(1, [A, B]))).toEqual([]);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it('samePages compares paths and sequences, not the order of an object’s keys (jsonb keeps its own)', () => {
    expect(samePages([{ path: '/x', ids: [A, B] }], [{ ids: [A, B], path: '/x' }])).toBe(true);
    expect(samePages([{ path: '/x', ids: [A, B] }], [{ path: '/x', ids: [B, A] }])).toBe(false);
    expect(samePages([{ path: '/x', ids: [A] }], [{ path: '/x', ids: [A] }, { path: '/y', ids: [] }])).toBe(false);
  });
});

describe('runOrderChecks', () => {
  let site: FakeSite;
  beforeAll(async () => {
    site = await startFakeSite();
  });
  afterAll(() => site.close());
  beforeEach(() => {
    site.pages.clear();
    site.requests.length = 0;
  });
  const run = (pages: Array<{ path: string; ids: string[] }>, timeoutMs = 150) =>
    runOrderChecks({ baseUrl: `${site.origin}/`, pages, ...release, pollMs: 20, timeoutMs });

  it('passes when every declared page does, and names each page that does not, with its last reason', async () => {
    site.pages.set('/a', { status: 200, html: html('', mark(A, B)) });
    site.pages.set('/b', { status: 200, html: html('', mark(B, A)) });
    expect(await run([{ path: '/a', ids: [A, B] }, { path: '/b', ids: [B, A] }])).toEqual([]);
    expect(await run([{ path: '/a', ids: [A, B] }, { path: '/b', ids: [A, B] }, { path: '/c', ids: [] }])).toEqual([
      { path: '/b', reason: 'order_differs' },
      { path: '/c', reason: 'status 404' },
    ]);
  });

  it('looks again until the window closes, so a page still being rebuilt passes once it is', async () => {
    let served = 0;
    site.pages.set('/a', () => ({ status: 200, html: html('', ++served < 3 ? mark(B, A) : mark(A, B)) }));
    expect(await run([{ path: '/a', ids: [A, B] }], 2_000)).toEqual([]);
    expect(served).toBe(3);
  });

  it('never fetches a path that is not root-relative on the site', async () => {
    expect(await run([{ path: '//evil.example/x', ids: [] }, { path: 'https://evil.example/', ids: [] }])).toEqual([
      { path: '//evil.example/x', reason: 'invalid_path' },
      { path: 'https://evil.example/', reason: 'invalid_path' },
    ]);
    expect(site.requests).toEqual([]);
  });
});
