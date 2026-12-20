import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/t/acme',
}));
vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: false }), default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('@/editor/home/NewEntryMenu', () => ({ NewEntryMenu: ({ types }: { types: { type: string }[] }) => <button data-new-entry={types.map((x) => x.type).join(',')} /> }));
vi.mock('@/editor/home/PendingActions', () => ({ PendingActions: ({ entryId }: { entryId: string }) => <span data-publish-here={entryId} /> }));
vi.mock('@/ui/TopBar', () => ({ TopBar: ({ title }: { title: string }) => <header data-top-bar={title} /> }));
const client = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
const user = vi.hoisted(() => ({ name: null as string | null }));
vi.mock('@/lib/auth/session', () => ({ currentUser: vi.fn(async () => ({ id: 'u1', email: 'a@b.is', name: user.name })) }));
const tenant = vi.hoisted(() => ({ current: null as null | { id: string; slug: string; name: string; status: 'active' | 'suspended' } }));
vi.mock('@/lib/tenant', () => ({
  currentTenant: vi.fn(async () => tenant.current),
  isActive: (row: { status: string }) => row.status === 'active',
}));
const moduleTypes: Record<string, string> = vi.hoisted(() => ({ news: 'Frétt', notice: 'Tilkynning' }));
const extra = vi.hoisted(() => ({ structure: [] as object[] }));
const website = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('@/modules/registry', () => ({
  getModule: () => ({ structure: [{ type: 'news', label: 'Fréttir' }, ...extra.structure], types: [] }),
  getType: (slug: string, type: string) => (slug === 'acme' && moduleTypes[type] ? { name: type, label: moduleTypes[type] } : undefined),
  getAnalyticsWebsiteId: () => website.id,
}));

// The streamed parts, as stand-ins that show what they were given.
const streamed = vi.hoisted(() => ({ activity: [] as unknown[], editors: [] as unknown[], homeCard: [] as unknown[] }));
vi.mock('@/editor/home/People', () => ({
  Activity: (props: unknown) => {
    streamed.activity.push(props);
    return <section data-activity="" />;
  },
  Editors: (props: unknown) => {
    streamed.editors.push(props);
    return <section data-editors="" />;
  },
}));
vi.mock('@/editor/analytics/HomeCard', () => ({
  HomeCard: (props: unknown) => {
    streamed.homeCard.push(props);
    return <section data-home-card="" />;
  },
  HomeCardLoading: () => <section data-home-card-loading="" />,
}));
const summary = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('@/lib/analytics/umami', () => ({
  loadSummary: vi.fn((...args: unknown[]) => {
    summary.calls.push(args);
    return Promise.resolve({ ok: false, code: 'unavailable' });
  }),
}));
const people = vi.hoisted(() => ({ calls: [] as string[], answer: null as unknown }));
vi.mock('@/privileged/editors/people-route', () => ({
  tenantPeopleAsEditor: vi.fn(async (slug: string) => {
    people.calls.push(slug);
    if (people.answer instanceof Error) throw people.answer;
    return people.answer;
  }),
}));
vi.mock('@/editor/server/top-pages', () => ({ resolveTopPages: vi.fn(async () => []) }));

type Row = { id: string; type: string; title: string; status: string; updated_at: string; draft_version?: number };
const load = vi.hoisted(() => ({ calls: [] as unknown[][], waiting: [] as Row[], drafts: [] as Row[], publications: [] as unknown[] }));
vi.mock('@/editor/server/tenant-overview', () => ({
  loadTenantOverview: vi.fn(async (...args: unknown[]) => {
    load.calls.push(args);
    return {
      band: { heading: 'Staðan', tag: false, lastPublished: null, viewChanges: false, siteUrl: null },
      waiting: { ok: true, value: load.waiting },
      waitingTotal: load.waiting.length,
      showingWaiting: false,
      drafts: { ok: true, value: load.drafts },
      thumbs: new Map(),
      publications: { ok: true, value: load.publications },
      saves: { ok: true, value: [] },
      trash: { ok: true, value: [] },
      trashSoon: { count: 0, soonest: null },
      status: { ok: false, code: 'x' },
    };
  }),
}));

const missingAlt = vi.hoisted(() => ({ calls: [] as unknown[][], answer: [2] as (number | null)[] | Error }));
vi.mock('@/editor/server/library', () => ({
  countLibraryFiles: vi.fn(async (...args: unknown[]) => {
    missingAlt.calls.push(args);
    if (missingAlt.answer instanceof Error) throw missingAlt.answer;
    return missingAlt.answer;
  }),
}));

const { default: TenantHome } = await import('../page');

const ACTIVE = { id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme', name: 'Acme', status: 'active' as const };
const render = async (searchParams: Record<string, string | string[] | undefined> = {}) => {
  const element = await TenantHome({ params: Promise.resolve({ tenant: 'acme' }), searchParams: Promise.resolve(searchParams) });
  return element === null ? null : renderToStaticMarkup(element);
};
const row = (id: string, type: string, status = 'changed'): Row => ({ id, type, title: `Færsla ${id}`, status, updated_at: '2026-11-05T12:00:00Z' });

beforeEach(() => {
  user.name = null;
  load.calls = [];
  load.waiting = [];
  load.drafts = [];
  load.publications = [];
  missingAlt.calls = [];
  missingAlt.answer = [2];
  tenant.current = ACTIVE;
  extra.structure = [];
  website.id = null;
  summary.calls = [];
  people.calls = [];
  people.answer = { ok: true, you: 'u1', people: [], invitations: 0 };
  streamed.activity = [];
  streamed.editors = [];
  streamed.homeCard = [];
});

describe('the tenant home', () => {
  it('keeps the top bar and renders the start page in main', async () => {
    const html = await render();
    expect(html).toContain(`data-top-bar="${t.app.title}"`);
    expect(html).toContain('<main class="page page-home">');
    expect(html).toContain('<h1 class="kicker home-kicker">Acme</h1>');
    expect(html).toContain('Staðan');
    expect(html).toMatch(/<p class="greet home-greet">(Góðan daginn|Gott kvöld|Gaman að sjá þig)\.<\/p>/);
    expect(html).toContain('data-new-entry="news"');
    expect(html).toContain('data-activity=""');
    expect(html).toContain('data-editors=""');
  });

  it('leaves a list out of „Ný færsla“ when the module says so', async () => {
    extra.structure = [{ type: 'staff', label: 'Starfsfólk', createOnHome: false }, { type: 'work', label: 'Verk' }];
    expect(await render()).toContain('data-new-entry="news,work"');
  });

  it('greets the editor by the first word of their full name, by the hour the page is rendered', async () => {
    user.name = 'Jón-Gunnar Ólafsson';
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T20:00:00Z') });
    try {
      expect(await render()).toContain('<p class="greet home-greet">Gott kvöld, Jón-Gunnar.</p>');
    } finally {
      vi.useRealTimers();
    }
  });

  it('loads under the editor client, for the resolved tenant, at one instant', async () => {
    await render();
    expect(load.calls).toEqual([[client, { tenantId: ACTIVE.id, structure: [{ type: 'news', label: 'Fréttir' }], showWaiting: false, mediaPathOf: expect.any(Function), now: expect.any(Date) }]]);
  });

  it("counts the images without alt text through the library's own filter, for the reminder", async () => {
    const html = await render();
    expect(missingAlt.calls).toEqual([[client, ACTIVE.id, '', ['missing-alt']]]);
    expect(html).toContain('2 myndir vantar alt-texta');
    expect(html).toContain('href="/t/acme/assets?filter=missing-alt"');
  });

  it('leaves the reminder out when the count cannot be read, and still shows the page', async () => {
    missingAlt.answer = new Error('asset_list: 42501');
    const html = await render();
    expect(html).not.toContain('alt-texta');
    expect(html).toContain('Staðan');
  });

  it('asks for the waiting entries only for the exact param', async () => {
    await render({ breytingar: '1' });
    await render({ breytingar: ['1'] });
    await render({ breytingar: '2' });
    expect(load.calls.map((call) => (call[1] as { showWaiting: boolean }).showWaiting)).toEqual([true, false, false]);
  });

  describe('the type label of a waiting row', () => {
    it("is the structure's label, then the module's for a type outside the structure", async () => {
      load.waiting = [row('e1', 'news'), row('e2', 'notice')];
      const html = await render();
      expect(html).toContain(' · Fréttir');
      expect(html).toContain(' · Tilkynning');
      expect(html).not.toContain('>Frétt<');
      expect(html).not.toContain(' · notice');
    });

    it('is left out when neither has one, and the key is never shown', async () => {
      load.waiting = [row('e3', 'ghost')];
      const html = await render();
      expect(html).toContain('Færsla e3');
      expect(html).toMatch(/home-tag-warning">[^<]*<\/span> · <time/);
      expect(html).not.toContain(' · ghost');
    });
  });

  it('offers publishing in place only for a plain change with its version', async () => {
    load.waiting = [{ ...row('c1', 'news'), draft_version: 4 }, row('c2', 'news')];
    load.drafts = [{ ...row('d1', 'news', 'draft'), draft_version: 1 }];
    const html = await render();
    expect(html).toContain('data-publish-here="c1"');
    expect(html).not.toContain('data-publish-here="c2"');
    expect(html).not.toContain('data-publish-here="d1"');
    expect(html).toContain(t.home.continue);
  });

  it('leaves what the page lists above out of the timeline', async () => {
    load.waiting = [row('w1', 'news')];
    load.drafts = [row('d1', 'news', 'draft')];
    const at = new Date(Date.now() - 3_600_000).toISOString();
    const published = (id: string) => ({ entry_id: id, title: id, requested_by: 'u1', committed_at: at, type: 'news', slug: id, archived_at: null });
    load.publications = [published('w1'), published('d1'), published('p1')];
    await render();
    const { days } = streamed.activity[0] as { days: { events: { entry: { id: string } }[] }[] };
    expect(days.flatMap((day) => day.events.map((event) => event.entry.id))).toEqual(['p1']);
  });

  it('looks the names up for the timeline and the editors once, for the tenant', async () => {
    await render();
    expect(people.calls).toEqual(['acme']);
    const { peoplePromise } = streamed.activity[0] as { peoplePromise: Promise<unknown> };
    expect(peoplePromise).toBe((streamed.editors[0] as { peoplePromise: Promise<unknown> }).peoplePromise);
    await expect(peoplePromise).resolves.toMatchObject({ ok: true, you: 'u1' });
  });

  it('turns a failed or refused name lookup into "no names", never an error page', async () => {
    people.answer = new Error('auth admin: secret');
    await render();
    await expect((streamed.activity[0] as { peoplePromise: Promise<unknown> }).peoplePromise).resolves.toEqual({ ok: false });
    people.answer = { ok: false, code: 'not_found' };
    await render();
    await expect((streamed.activity[1] as { peoplePromise: Promise<unknown> }).peoplePromise).resolves.toEqual({ ok: false });
  });

  it('asks Umami nothing and shows no figures without a website', async () => {
    const html = await render();
    expect(summary.calls).toEqual([]);
    expect(streamed.homeCard).toEqual([]);
    expect(html).toContain('home-grid home-grid-quiet');
  });

  it("starts the figures with the module's website, at the page's instant", async () => {
    website.id = 'w-123';
    const html = await render();
    expect(summary.calls).toEqual([['w-123', expect.any(Date)]]);
    expect(summary.calls[0]![1]).toBe((load.calls[0]![1] as { now: Date }).now);
    expect(streamed.homeCard[0]).toMatchObject({ tenantSlug: 'acme', analyticsHref: '/t/acme/analytics' });
    expect(html).toContain('home-grid-an');
  });

  it('renders nothing and reads nothing for an inactive tenant', async () => {
    tenant.current = { ...ACTIVE, status: 'suspended' };
    website.id = 'w-123';
    expect(await render()).toBeNull();
    expect(load.calls).toEqual([]);
    expect(summary.calls).toEqual([]);
    expect(people.calls).toEqual([]);
  });

  it('answers 404 for an unknown tenant, and looks nothing up', async () => {
    tenant.current = null;
    await expect(render()).rejects.toThrow('NOT_FOUND');
    expect(people.calls).toEqual([]);
    expect(summary.calls).toEqual([]);
  });
});
