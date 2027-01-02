// The start page's most visited pages (editor/server/top-pages.ts): Umami's addresses matched to
// published entries by the module's own site paths, from what is published, never a draft.
import type { ModuleManifest } from '@litljomi/cms-schema';
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { AnalyticsResult } from '@/lib/analytics/range';
import { normalizePath, resolveTopPages, slugCandidate, titlePages, withPageTitles } from '../top-pages';

type Call = { table: string; columns: string; eq: Record<string, unknown>; is: Record<string, unknown>; in: Record<string, unknown[]>; or: string[]; limit?: number };
type Answer = { data?: unknown; error?: { code: string } | null };

function fakeClient(answer: (call: Call) => Answer) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, columns: '', eq: {}, is: {}, in: {}, or: [] };
    calls.push(call);
    const builder = {
      select: (columns: string) => ((call.columns = columns), builder),
      eq: (column: string, value: unknown) => ((call.eq[column] = value), builder),
      is: (column: string, value: unknown) => ((call.is[column] = value), builder),
      in: (column: string, values: unknown[]) => ((call.in[column] = values), builder),
      or: (filter: string) => (call.or.push(filter), builder),
      order: () => builder,
      limit: (n: number) => ((call.limit = n), builder),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve()
          .then(() => answer(call))
          .then((a) => ({ data: a.data ?? null, error: a.error ?? null }))
          .then(resolve, reject),
    };
    return builder;
  };
  return { client: { from } as unknown as SupabaseClient, calls };
}

const TENANT = '00000000-0000-4000-8000-0000000000f1';
// News at /frettir/<slug>, projects at /verk/<year>/<slug> (by the published sort_at), the front
// page at /, and a staff list with no page of its own.
const MODULE = {
  structure: [{ type: 'news', label: 'Fréttir' }, { type: 'project', label: 'Verk' }, { type: 'home', label: 'Forsíða', singleton: true }],
  site: {
    news: { path: (e: { slug: string | null }) => `/frettir/${e.slug}` },
    project: { path: (e: { slug: string | null; sortAt: string | null }) => `/verk/${e.sortAt?.slice(0, 4)}/${e.slug}` },
    home: { path: () => '/' },
    staff: {},
  },
} as unknown as ModuleManifest;
const mediaPathOf = (type: string) => (type === 'news' ? 'cover' : null);
const resolve = (client: SupabaseClient, pages: { name: string; visitors: number }[], module: ModuleManifest = MODULE) =>
  resolveTopPages(client, { tenantId: TENANT, tenantSlug: 'acme', module, mediaPathOf }, pages);
const row = (entry_id: string, type: string, slug: string | null, title: string, sort_at: string | null = null) => ({ entry_id, type, slug, title, sort_at });

describe('normalizePath', () => {
  it.each([
    ['/frettir/a/', '/frettir/a'],
    ['/frettir/a?utm=x#top', '/frettir/a'],
    ['frettir/a', '/frettir/a'],
    ['/', '/'],
    ['', '/'],
    ['/%C3%BEj%C3%B3%C3%B0', '/þjóð'],
    ['/%E0%A4%A', '/%E0%A4%A'],
  ])('%s → %s', (raw, path) => expect(normalizePath(raw)).toBe(path));
});

describe('slugCandidate', () => {
  it.each([
    ['/frettir/ny-frett', 'ny-frett'],
    ['/verk/2024/hus-2', 'hus-2'],
    ['/', null],
    ['/frettir/Not_A_Slug', null],
    ['/þjóð', null],
  ])('%s → %s', (path, slug) => expect(slugCandidate(path)).toBe(slug));
});

describe('resolveTopPages', () => {
  it('reads nothing without pages, or when the module writes no address', async () => {
    const none = fakeClient(() => ({ data: [] }));
    expect(await resolve(none.client, [])).toEqual([]);
    const pathless = fakeClient(() => ({ data: [] }));
    expect(await resolve(pathless.client, [{ name: '/frettir/a', visitors: 3 }], { site: { staff: {} } } as unknown as ModuleManifest)).toEqual([{ path: '/frettir/a', visitors: 3, entry: null }]);
    expect([...none.calls, ...pathless.calls]).toEqual([]);
  });

  it('reads the published, untrashed revisions of the pathed types, by the candidate slugs and the single pages', async () => {
    const { client, calls } = fakeClient(() => ({ data: [] }));
    await resolve(client, [{ name: '/frettir/a', visitors: 9 }, { name: '/', visitors: 5 }, { name: '/verk/2024/b', visitors: 2 }]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ table: 'revision_list', columns: 'entry_id, title, sort_at, type, slug', eq: { tenant_id: TENANT, is_published: true }, is: { archived_at: null } });
    expect(calls[0]!.in.type).toEqual(['news', 'project', 'home']);
    expect(calls[0]!.or).toEqual(['slug.in.(a,b),slug.is.null']);
  });

  it('asks for the single pages only when no address ends in a slug', async () => {
    const { client, calls } = fakeClient(() => ({ data: [] }));
    await resolve(client, [{ name: '/', visitors: 5 }]);
    expect(calls[0]!.or).toEqual(['slug.is.null']);
  });

  it("matches by the address the module writes from the published slug and sort_at, with the revision's title, or a single page's label", async () => {
    const published = [
      row('n1', 'news', 'a', 'Birti titillinn'),
      // The same slug in another year is another project.
      row('p1', 'project', 'b', 'Verkefni 2023', '2023-05-01T00:00:00Z'),
      row('p2', 'project', 'b', 'Verkefni 2024', '2024-05-01T00:00:00Z'),
      row('h1', 'home', null, 'Velkomin til okkar'),
    ];
    const { client } = fakeClient((c) => (c.table === 'revision_list' ? { data: published } : { data: [] }));
    const top = await resolve(client, [
      { name: '/frettir/a/', visitors: 9 },
      { name: '/verk/2024/b', visitors: 4 },
      { name: '/', visitors: 3 },
      { name: '/um-okkur', visitors: 1 },
    ]);
    expect(top.map((p) => [p.path, p.entry?.id ?? null, p.entry?.title ?? null])).toEqual([
      ['/frettir/a', 'n1', 'Birti titillinn'],
      ['/verk/2024/b', 'p2', 'Verkefni 2024'],
      ['/', 'h1', 'Forsíða'],
      ['/um-okkur', null, null],
    ]);
    expect(top[0]!.entry!.href).toBe('/t/acme/news/a');
    expect(top[2]!.entry!.href).toBe('/t/acme/home/h1');
  });

  it('shows at most five, in the order given', async () => {
    const { client } = fakeClient(() => ({ data: [] }));
    const pages = Array.from({ length: 8 }, (_, i) => ({ name: `/x${i}`, visitors: 10 - i }));
    expect((await resolve(client, pages)).map((p) => p.path)).toEqual(['/x0', '/x1', '/x2', '/x3', '/x4']);
  });

  it("reads the matched entries' pictures in one read, the first at the type's path", async () => {
    const { client, calls } = fakeClient((c) =>
      c.table === 'revision_list'
        ? { data: [row('n1', 'news', 'a', 'A'), row('h1', 'home', null, 'Velkomin til okkar')] }
        : { data: [{ entry_id: 'n1', asset_id: 'body', type: 'news', path: 'body' }, { entry_id: 'n1', asset_id: 'cover', type: 'news', path: 'cover' }] },
    );
    const top = await resolve(client, [{ name: '/frettir/a', visitors: 9 }, { name: '/', visitors: 5 }]);
    const refs = calls.filter((c) => c.table === 'draft_asset_refs');
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ eq: { tenant_id: TENANT }, in: { entry_id: ['n1'] } });
    expect(top.map((p) => [p.entry?.thumb, p.entry?.pictured])).toEqual([
      ['cover', true],
      [null, false],
    ]);
  });

  it('leaves every address as it is when the read fails or throws, and a picture out when its read fails', async () => {
    const failed = fakeClient(() => ({ error: { code: '42501' } }));
    expect((await resolve(failed.client, [{ name: '/frettir/a', visitors: 1 }]))[0]!.entry).toBeNull();
    const thrown = fakeClient(() => {
      throw new Error('network');
    });
    expect((await resolve(thrown.client, [{ name: '/frettir/a', visitors: 1 }]))[0]!.entry).toBeNull();
    const noPicture = fakeClient((c) => (c.table === 'revision_list' ? { data: [row('n1', 'news', 'a', 'A')] } : { error: { code: '42501' } }));
    expect((await resolve(noPicture.client, [{ name: '/frettir/a', visitors: 1 }]))[0]!.entry).toMatchObject({ id: 'n1', thumb: null });
  });

  it('matches nothing for a module that cannot write an entry’s address', async () => {
    const broken = { structure: [], site: { news: { path: () => { throw new Error('no slug'); } } } } as unknown as ModuleManifest;
    const { client } = fakeClient(() => ({ data: [row('n1', 'news', 'a', 'A')] }));
    expect((await resolve(client, [{ name: '/frettir/a', visitors: 1 }], broken))[0]!.entry).toBeNull();
  });
});

// ST-05: „Tölfræði“'s pages by the title of the published entry at each address.
describe('titlePages', () => {
  const titled = (client: SupabaseClient, pages: { name: string; visitors: number }[], module: ModuleManifest = MODULE) => titlePages(client, { tenantId: TENANT, module }, pages);
  const published = [row('n1', 'news', 'a', 'Birti titillinn'), row('p2', 'project', 'b', 'Verkefni 2024', '2024-05-01T00:00:00Z'), row('h1', 'home', null, 'Velkomin til okkar'), row('n2', 'news', 'c', '  ')];

  it("gives each address its published entry's title, a single page's its label, and leaves an address that is no entry's as it is", async () => {
    const { client } = fakeClient(() => ({ data: published }));
    expect(
      await titled(client, [
        { name: '/frettir/a', visitors: 9 },
        { name: '/verk/2024/b', visitors: 4 },
        { name: '/', visitors: 3 },
        { name: '/um-okkur', visitors: 2 },
        { name: '/verk/2023/b', visitors: 1 },
      ]),
    ).toEqual([
      { name: '/frettir/a', visitors: 9, title: 'Birti titillinn' },
      { name: '/verk/2024/b', visitors: 4, title: 'Verkefni 2024' },
      { name: '/', visitors: 3, title: 'Forsíða' },
      { name: '/um-okkur', visitors: 2 },
      { name: '/verk/2023/b', visitors: 1 },
    ]);
  });

  it("keeps every row, its address and its figure, in Umami's order: two addresses of one entry stay two rows", async () => {
    const { client } = fakeClient(() => ({ data: published }));
    const pages = [
      { name: '/frettir/a', visitors: 9 },
      { name: '/frettir/a/', visitors: 4 },
      { name: '/frettir/a?utm_source=x', visitors: 1 },
    ];
    const rows = await titled(client, pages);
    expect(rows.map(({ name, visitors }) => ({ name, visitors }))).toEqual(pages);
    expect(rows.map((r) => r.title)).toEqual(['Birti titillinn', 'Birti titillinn', 'Birti titillinn']);
  });

  it('gives no title for an entry whose published title is empty: its address says more', async () => {
    const { client } = fakeClient(() => ({ data: published }));
    expect(await titled(client, [{ name: '/frettir/c', visitors: 2 }])).toEqual([{ name: '/frettir/c', visitors: 2 }]);
  });

  it('matches every page it is given with one read, and no read of pictures', async () => {
    const { client, calls } = fakeClient(() => ({ data: published }));
    const pages = Array.from({ length: 10 }, (_, i) => ({ name: i === 0 ? '/frettir/a' : `/frettir/x${i}`, visitors: 20 - i }));
    const rows = await titled(client, pages);
    expect(rows).toHaveLength(10);
    expect(rows[0]!.title).toBe('Birti titillinn');
    expect(calls.map((c) => c.table)).toEqual(['revision_list']);
    expect(calls[0]).toMatchObject({ eq: { tenant_id: TENANT, is_published: true }, is: { archived_at: null } });
    expect(calls[0]!.or).toEqual([`slug.in.(a,${Array.from({ length: 9 }, (_, i) => `x${i + 1}`).join(',')}),slug.is.null`]);
  });

  it('reads nothing without pages or for a module that writes no address, and leaves the addresses when the read fails or throws', async () => {
    const none = fakeClient(() => ({ data: published }));
    expect(await titled(none.client, [])).toEqual([]);
    expect(await titled(none.client, [{ name: '/frettir/a', visitors: 3 }], { site: { staff: {} } } as unknown as ModuleManifest)).toEqual([{ name: '/frettir/a', visitors: 3 }]);
    expect(none.calls).toEqual([]);
    const failed = fakeClient(() => ({ error: { code: '42501' } }));
    expect(await titled(failed.client, [{ name: '/frettir/a', visitors: 3 }])).toEqual([{ name: '/frettir/a', visitors: 3 }]);
    const thrown = fakeClient(() => {
      throw new Error('network');
    });
    expect(await titled(thrown.client, [{ name: '/frettir/a', visitors: 3 }])).toEqual([{ name: '/frettir/a', visitors: 3 }]);
  });
});

describe('withPageTitles', () => {
  const DATA = { range: 7 as const, totals: { visitors: 1, visits: 1, pageviews: 2 }, previous: { visitors: 0, visits: 0, pageviews: 0 }, days: [], referrers: [], sources: [], contacts: [] };
  const ok = (pages: { name: string; visitors: number }[]): AnalyticsResult => ({ status: 'ok', data: { ...DATA, pages } });

  it("adds the titles to a period's pages and changes nothing else of it", async () => {
    const { client } = fakeClient(() => ({ data: [row('n1', 'news', 'a', 'Birti titillinn')] }));
    const result = await withPageTitles(client, { tenantId: TENANT, module: MODULE }, ok([{ name: '/frettir/a', visitors: 9 }, { name: '/x', visitors: 1 }]));
    expect(result).toEqual({ status: 'ok', data: { ...DATA, pages: [{ name: '/frettir/a', visitors: 9, title: 'Birti titillinn' }, { name: '/x', visitors: 1 }] } });
  });

  it('passes on a period without figures as it is, and reads nothing for it, for no module, or for no pages', async () => {
    const { client, calls } = fakeClient(() => ({ data: [] }));
    for (const result of [{ status: 'error' }, { status: 'not-configured' }] as AnalyticsResult[]) expect(await withPageTitles(client, { tenantId: TENANT, module: MODULE }, result)).toBe(result);
    const figures = ok([{ name: '/frettir/a', visitors: 9 }]);
    expect(await withPageTitles(client, { tenantId: TENANT, module: undefined }, figures)).toBe(figures);
    const empty = ok([]);
    expect(await withPageTitles(client, { tenantId: TENANT, module: MODULE }, empty)).toBe(empty);
    // A period read by an older loader, or mocked, may have no pages at all.
    const bare = { status: 'ok', data: { range: 7 } } as unknown as AnalyticsResult;
    expect(await withPageTitles(client, { tenantId: TENANT, module: MODULE }, bare)).toBe(bare);
    expect(calls).toEqual([]);
  });

  it('never fails the period: whatever the match throws, the figures are passed on with their addresses', async () => {
    const figures = ok([{ name: '/frettir/a', visitors: 9 }]);
    const broken = { from: () => { throw new Error('no client'); } } as unknown as SupabaseClient;
    expect(await withPageTitles(broken, { tenantId: TENANT, module: MODULE }, figures)).toEqual(figures);
  });
});
