import { describe, expect, it, vi } from 'vitest';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import { signPreviewToken } from '@litljomi/cms-sdk';
import { pagesBeside, placedBy } from '@/editor/server/preview-pages';
import { temporarySlug } from '@/lib/preview-pages';
import { manualTypes, releaseView } from '@/lib/release-view';
import type { SupabaseClient } from '@/lib/supabase/types';
import { getModule, getType } from '@/modules/registry';
import { readPreview } from '../endpoint';
import { mintPreviewToken } from '../token';

// The pages the editor's page offers beside „Forskoða“, read with the editor's session, and the pages the
// token route accepts, over the delivered release, are the same, by each client's own checks and wherever
// the entry stands among many (architecture §7.5).

const NOW = 1_800_000_000;
const TENANT = '00000000-0000-4000-8000-00000000a002';
const SECRET = 'preview-secret-of-the-site-0123456789';
const idOf = (n: number) => `0b5d4c1e-2f3a-4b5c-8d7e-${String(n).padStart(12, '0')}`;
const NEW = idOf(999);
/** The nth newest of the type's entries: one a day, back from the end of 2025. */
const dayOf = (n: number) => new Date(Date.UTC(2025, 11, 31 - n)).toISOString().slice(0, 10);

type Published = { id: string; slug: string; sortAt: string | null };
const newsList = (count: number): Published[] => Array.from({ length: count }, (_, n) => ({ id: idOf(n), slug: `f-${n}`, sortAt: dayOf(n) })).reverse();

/** What both sides answer for an entry whose draft is `data`, `published` being on the site and in the database. */
function sides(tenant: string, typeName: string, published: Published[], entry: { id: string; slug: string | null; data: Record<string, unknown> }, delivered = published) {
  const type = getType(tenant, typeName)!;
  const iso = (d: string | null) => (d === null ? null : new Date(d).toISOString());
  const bundle = { format: 1, tenant, release: 1, generatedAt: '', entries: { [typeName]: delivered.map((e) => ({ id: e.id, revisionId: 'r', contentHash: 'h', slug: e.slug, title: 'T', sortAt: iso(e.sortAt), firstPublishedAt: '', lastPublishedAt: '', schemaVersion: 1, data: {} }) as BundleEntry) } } as Bundle;
  const answers: Record<string, unknown> = {
    worker_preview_tenant: TENANT,
    worker_preview_sites: [{ id: 's', preview_url: 'https://site.example/api/cms/preview', preview_secret: SECRET }],
    worker_preview_draft: { entry: { id: entry.id, type: typeName, slug: entry.slug, archived: false, first_published_at: null, last_published_at: null }, draft: { data: entry.data, version: 4, schema_version: type.version }, assets: [] },
    worker_previous_release: { id: 'r1', number: 1, bundle_path: `${tenant}/releases/1.json` },
  };
  const rpc = async (fn: string) => ({ data: answers[fn] ?? null, error: null });
  const reads: string[] = [];
  const one: Record<string, unknown> = { entry_list: { tenant_id: TENANT, draft_version: 4 }, my_tenants: { id: TENANT, slug: tenant, status: 'active' } };
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      in: () => query,
      is: () => query,
      order: () => query,
      maybeSingle: async () => ({ data: one[table], error: null }),
      range: async (a: number, b: number) => {
        reads.push(table);
        // As PostgREST writes a timestamp, which is not how a bundle does.
        return { data: published.slice(a, b + 1).map((e) => ({ id: e.id, slug: e.slug, sort_at: e.sortAt === null ? null : `${e.sortAt}T00:00:00+00:00` })), error: null };
      },
    };
    return query;
  };
  const admin = { rpc, schema: () => ({ rpc }) } as unknown as SupabaseClient;
  const editor = { from, auth: { getUser: async () => ({ data: { user: {} }, error: null }) }, schema: () => ({ from }) } as unknown as SupabaseClient;
  const shared = { admin, nowSeconds: () => NOW, storage: { download: async () => new TextEncoder().encode(JSON.stringify(bundle)) } };
  return {
    reads,
    offered: async () => (await pagesBeside(editor, { id: TENANT, slug: tenant }, type, entry))!,
    mint: (path?: string) => mintPreviewToken({ editor, ...shared }, { entryId: entry.id, ...(path !== undefined && { path }) }),
    preview: () => readPreview(shared, { tenant, token: signPreviewToken({ tenant, entry_id: entry.id, draft_version: 4, exp: NOW + 600 }, SECRET) }),
  };
}

/** The pages offered, each checked to be accepted; and the refusal of any other page names the same ones. */
async function agreed(side: ReturnType<typeof sides>): Promise<string[]> {
  const offered = await side.offered();
  for (const path of offered) {
    const r = await side.mint(path);
    expect(r.ok && new URL(r.url).searchParams.get('path'), path).toBe(path);
  }
  expect(await side.mint('/annars-stadar')).toEqual({ ok: false, failure: 'path_unknown', pages: offered });
  return offered;
}

const labakNews = (n: number, date = dayOf(n)) => ({ id: idOf(n), slug: `f-${n}`, data: { title: 'T', date } });

describe("LABAK's news, 40 of them", () => {
  const published = newsList(40);
  it.each([
    [0, ['/frettir', '/']],
    [5, ['/frettir', '/']],
    [6, ['/frettir']],
    [11, ['/frettir']],
    [12, ['/frettir/sida/2']],
    [25, ['/frettir/sida/3']],
    [39, ['/frettir/sida/4']],
  ])('the one with %i newer is offered the pages it is on', async (n, pages) => {
    expect(await agreed(sides('labak', 'news', published, labakNews(n)))).toEqual(pages);
  });

  it("goes by the draft's date, not the published one", async () => {
    expect(await agreed(sides('labak', 'news', published, labakNews(25, '2026-01-01')))).toEqual(['/frettir', '/']);
    expect(await agreed(sides('labak', 'news', published, labakNews(0, '2001-01-01')))).toEqual(['/frettir/sida/4']);
  });

  it('a new one stands where its date puts it, and without an address too', async () => {
    const entry = (date: string) => ({ id: NEW, slug: null, data: { date } });
    expect(await agreed(sides('labak', 'news', published, entry('2026-01-01')))).toEqual(['/frettir', '/']);
    // 41 with it, the oldest of them: the fourth page.
    expect(await agreed(sides('labak', 'news', published, entry('2001-01-01')))).toEqual(['/frettir/sida/4']);
    const first = await sides('labak', 'news', published, entry('2026-01-01')).mint();
    expect(first.ok && new URL(first.url).searchParams.get('path')).toMatch(new RegExp(`/${temporarySlug(NEW)}$`));
  });
});

describe('types put in order by hand', () => {
  const list = Array.from({ length: 9 }, (_, n) => ({ id: idOf(n), slug: `s-${n}`, sortAt: null }));
  const cake = { year: '2024', name: 'Kaka' };
  it("LABAK's first cake is on the home page and the next is not", async () => {
    const at = (n: number) => sides('labak', 'cake', list, { id: idOf(n), slug: `s-${n}`, data: cake });
    const [first, second] = [at(0), at(1)];
    // Its first page is /kaka-arsins, so what is beside it is the home page, or nothing.
    expect([await agreed(first), await agreed(second)]).toEqual([['/'], []]);
    expect(first.reads).toEqual(['entry_list']);
  });
  it('a new one stands first, as it will once it is published', async () => {
    const side = sides('labak', 'cake', list, { id: NEW, slug: null, data: cake });
    expect(await agreed(side)).toEqual(['/']);
    const shown = await side.preview();
    expect(shown.ok && shown.bundle.entries.cake!.map((e) => e.id)).toEqual([NEW, ...list.map((e) => e.id)]);
  });
});

describe("DLD's news", () => {
  const published = newsList(8);
  const news = (n: number, date = dayOf(n)) => ({ id: idOf(n), slug: `f-${n}`, data: { title: 'T', date, kind: 'frett' } });
  it.each([
    [0, ['/frettir', '/']],
    [2, ['/frettir', '/']],
    [3, ['/frettir']],
    [7, ['/frettir']],
  ])('the one with %i newer', async (n, pages) => {
    expect(await agreed(sides('dld', 'news', published, news(n)))).toEqual(pages);
  });
  it('one whose draft has a newer date, and one whose draft has none newer', async () => {
    expect(await agreed(sides('dld', 'news', published, news(7, '2026-02-01')))).toEqual(['/frettir', '/']);
  });
});

it('the pages are those of the content the preview shows, by the checks of the site itself', async () => {
  for (const tenant of ['labak', 'dld'])
    for (const n of [0, 2, 3, 6, 13, 25]) {
      const side = sides(tenant, 'news', newsList(30), { id: idOf(n), slug: `f-${n}`, data: { title: 'T', date: dayOf(n), ...(tenant === 'dld' && { kind: 'frett' }) } });
      const shown = await side.preview();
      if (!shown.ok) throw new Error(shown.failure);
      const module = getModule(tenant)!;
      const view = releaseView(shown.bundle, manualTypes(module));
      const entry = view.entries('news').find((e) => e.id === idOf(n))!;
      const present = module.site.news!.checks(entry, view, null).flatMap((c) => (c.expect === 'present' ? [c.path] : []));
      expect([module.site.news!.path!(entry), ...(await side.offered())]).toEqual([...new Set([module.site.news!.path!(entry), ...present])]);
    }
});

describe('what the editor reads for it', () => {
  it('nothing for a single page or a type the site shows nowhere; all of a type longer than one answer', async () => {
    const single = sides('dld', 'site-images', [], { id: NEW, slug: null, data: {} });
    expect([await single.offered(), single.reads]).toEqual([['/um-okkur'], []]);
    const nowhere = sides('demo', 'site-info', [], { id: NEW, slug: null, data: {} });
    expect([await nowhere.offered(), nowhere.reads]).toEqual([[], []]);
    const many = sides('labak', 'news', newsList(1001), { id: idOf(1000), slug: 'f-1000', data: { title: 'T', date: dayOf(1000) } });
    expect(await many.offered()).toEqual(['/frettir/sida/84']);
    expect(many.reads).toEqual(['revision_list', 'revision_list']);
  });

  it('a failed read is null, not „no page“, and takes nothing else with it', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const client = { from: () => { throw new Error('down'); } } as unknown as SupabaseClient;
    expect(await pagesBeside(client, { id: TENANT, slug: 'labak' }, getType('labak', 'news')!, labakNews(1))).toBeNull();
    expect(said).toHaveBeenCalledTimes(1);
    said.mockRestore();
  });

  it('names the field that places an entry, and none for one whose pages never change', () => {
    expect([placedBy('labak', getType('labak', 'news')!), placedBy('dld', getType('dld', 'site-images')!), placedBy('demo', getType('demo', 'notice')!)]).toEqual(['date', undefined, undefined]);
  });
});

it('a publish that is not delivered yet: the page offered is refused with the ones there are', async () => {
  // Seven newer news published since the release: the editor's page knows them, the preview does not show them.
  const published = newsList(20);
  const side = sides('labak', 'news', published, labakNews(8), published.slice(0, 13));
  expect(await side.offered()).toEqual(['/frettir']);
  expect(await side.mint('/frettir/sida/2')).toEqual({ ok: false, failure: 'path_unknown', pages: ['/frettir', '/'] });
});
