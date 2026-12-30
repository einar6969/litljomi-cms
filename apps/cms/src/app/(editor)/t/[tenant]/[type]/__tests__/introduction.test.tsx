// A list whose module gives it an introduction, or a place beside another list (the manifest's
// `intro` and a workspace of lists): what the list's page shows over its rows, and that it only reads.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StructureNode } from '@litljomi/cms-schema';
import { t } from '@/i18n/is';

vi.mock('next/navigation', async (importOriginal) => ({
  unstable_rethrow: (await importOriginal<typeof import('next/navigation')>()).unstable_rethrow,
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT ${to}`);
  }),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/app/(editor)/t/[tenant]/actions', () => ({ openSingletonAction: vi.fn() }));
vi.mock('@/editor/form/EntryForm', () => ({
  EntryForm: (p: { entryId: string; userId: string; restored: string | null; fixedHeading: string; inline?: { publish: string }; initialData: { text?: string } }) => (
    <div data-form={p.entryId} data-user={p.userId} data-restored={String(p.restored)} data-name={p.fixedHeading} data-publish={p.inline?.publish}>
      {p.initialData.text}
    </div>
  ),
}));

const TENANT = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme', name: 'Acme', status: 'active' as const };
const INTRO = '00000000-0000-4000-8000-0000000000e9';
const ROW = { id: '00000000-0000-4000-8000-0000000000e1', slug: null, title: 'Skaðabótaréttur', status: 'draft', updated_at: '2026-11-03T12:00:00Z' };
const detail = (over: Record<string, unknown> = {}) => ({ tenant_id: TENANT.id, type: 'lead', slug: null, data: { text: 'Við hjálpum' }, schema_version: 2, draft_version: 3, published_draft_version: null, first_published_at: null, status: 'draft', singleton: true, ...over });

const HISTORY = { items: [{ id: 'q1', action: 'publish', revision_id: 'rev-1', at: '2026-12-21T16:31:00Z' }], next: null, site: null, draft: null };
const db = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null, intro: [] as { id: string }[], introError: null as { code: string } | null, list: [] as unknown[], detail: null as unknown, rpcs: [] as string[] }));
vi.mock('@/lib/supabase/server', () => ({
  createEditorClient: vi.fn(async () => ({
    auth: { getUser: async () => ({ data: { user: db.user }, error: db.user ? null : { name: 'AuthSessionMissingError' } }) },
    rpc: async (name: string) => {
      // The list's dots: a read of what others changed, which these tests are not about.
      if (name === 'changes_since_visit') return { data: [], error: null };
      db.rpcs.push(name);
      if (name === 'entry_history') return { data: HISTORY, error: null };
      return { data: db.detail, error: null, status: 200 };
    },
    from: (table: string) => {
      let type = '';
      const answer = () => (table !== 'entry_list' ? { data: [], error: null, count: 0 } : type === 'lead' ? { data: db.introError ? null : db.intro, error: db.introError } : { data: db.list, error: null, count: 1 });
      const chain: Record<string, unknown> = { maybeSingle: async () => ({ data: null, error: null }), then: (resolve: (v: unknown) => void) => resolve(answer()) };
      for (const m of ['select', 'is', 'not', 'in', 'order', 'limit', 'range', 'ilike']) chain[m] = () => chain;
      chain.eq = (column: string, value: string) => {
        if (column === 'type') type = value;
        return chain;
      };
      return chain;
    },
  })),
}));
vi.mock('@/lib/tenant', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/tenant')>()), currentTenant: vi.fn(async () => TENANT) }));
const module = vi.hoisted(() => ({ structure: [] as unknown[] }));
vi.mock('@/modules/registry', () => {
  const type = (name: string, version: number) => ({ name, label: name, version, orderBy: 'text', preview: { title: 'text' }, fields: { text: { label: 'Texti', kind: 'text' } } });
  return { getType: (_: string, name: string) => type(name, name === 'lead' ? 2 : 1), getModule: () => ({ branding: {}, structure: module.structure, site: {} }) };
});

const { default: EntryListPage } = await import('../page');
const render = async (type = 'area', searchParams: Record<string, string> = {}) =>
  renderToStaticMarkup(await EntryListPage({ params: Promise.resolve({ tenant: 'acme', type }), searchParams: Promise.resolve(searchParams) }));

const WITH_INTRO: StructureNode[] = [{ type: 'area', label: 'Starfssvið', intro: { type: 'lead', label: 'Inngangur að starfssviðum', publish: 'Birta inngang' } }, { type: 'news', label: 'Fréttir' }];

beforeEach(() => {
  module.structure = WITH_INTRO;
  Object.assign(db, { user: { id: 'u1' }, intro: [{ id: INTRO }], introError: null, list: [ROW], detail: detail(), rpcs: [] });
});
afterEach(() => vi.restoreAllMocks());

describe('an introduction over its list', () => {
  it('is the page’s own form, under its own name and publish words, between the heading and the rows', async () => {
    const html = await render();
    expect(html).toContain(`data-form="${INTRO}" data-user="u1" data-restored="null" data-name="Inngangur að starfssviðum" data-publish="Birta inngang"`);
    expect(html.indexOf('<h1>')).toBeLessThan(html.indexOf('data-form'));
    expect(html.indexOf('data-form')).toBeLessThan(html.indexOf('entry-search'));
    expect(html).toContain('Skaðabótaréttur');
  });

  it('stays while the list is searched, also when nothing matches, and over an empty list', async () => {
    db.list = [];
    expect(await render('area', { q: 'x' })).toContain(`data-form="${INTRO}"`);
    expect(await render()).toContain(`data-form="${INTRO}"`);
  });

  it('says so after a restore from its history, which reopens this address with the version restored', async () => {
    expect(await render('area', { restored: 'rev-1' })).toContain('data-restored="2026-12-21T16:31:00Z"');
  });

  it('is on its own list alone', async () => {
    expect(await render('news')).not.toContain('data-form');
  });

  it('without an entry offers to write one, and creates nothing by being shown', async () => {
    db.intro = [];
    const html = await render();
    expect(html).toContain(t.intro.none);
    expect(html).toContain(t.intro.start);
    expect(html).toContain('Skaðabótaréttur');
    expect(db.rpcs).toEqual([]);
  });

  it.each([
    ['in the trash', { status: 'archived' }],
    ['not marked a singleton', { singleton: false }],
    ['another tenant’s', { tenant_id: '00000000-0000-4000-8000-0000000000f2' }],
  ])('shows nothing of an entry that is %s', async (_case, over) => {
    db.detail = detail(over);
    const html = await render();
    expect(html).not.toContain('Við hjálpum');
    expect(html).toContain(t.intro.start);
    expect(db.rpcs).toEqual(['entry_detail_by_id']);
  });

  it('whose draft is of an older version leads to its own page, where it is updated', async () => {
    db.detail = detail({ schema_version: 1 });
    const html = await render();
    expect(html).not.toContain('data-form');
    expect(html).toMatch(new RegExp(`<a href="/t/acme/lead"[^>]*>${t.intro.open}</a>`));
  });

  it('that can’t be read takes nothing from the list, and is never read as missing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.introError = { code: '57014' };
    const html = await render();
    expect(html).toContain('Skaðabótaréttur');
    expect(html).toContain('href="/t/acme/lead"');
    expect(html).not.toContain(t.intro.start);
    expect(log).toHaveBeenCalledWith('[editor] the introduction could not be read:', 'entry_list: 57014');
  });

  it('sends a signed-out editor to /login', async () => {
    db.user = null;
    await expect(render()).rejects.toThrow('REDIRECT /login');
  });
});

describe('lists in one place', () => {
  it('have their tabs over the heading, each at its own address, named as the place is', async () => {
    module.structure = [{ workspace: 'Starfsfólk', items: [{ type: 'lawyer', label: 'Lögmenn' }, { type: 'staff', label: 'Aðrir starfsmenn' }] }];
    const html = await render('staff');
    expect(html).toMatch(/<nav class="tabs tabs-joined" aria-label="Starfsfólk">/);
    expect(html).toMatch(/<a href="\/t\/acme\/lawyer" class="tab">Lögmenn<\/a>/);
    expect(html).toMatch(/<a href="\/t\/acme\/staff" class="tab" aria-current="page">Aðrir starfsmenn<\/a>/);
    expect(html).toContain('<h1>Aðrir starfsmenn</h1>');
    expect(html.indexOf('tabs-joined')).toBeLessThan(html.indexOf('<h1>'));
  });

  it('are no concern of a list that stands alone', async () => {
    expect(await render('news')).not.toContain('tabs-joined');
  });
});
