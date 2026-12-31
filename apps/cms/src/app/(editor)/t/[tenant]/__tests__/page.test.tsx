import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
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
  getModule: () => ({ structure: [{ type: 'news', label: 'Fréttir' }, ...extra.structure], types: [], site: {} }),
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
const load = vi.hoisted(() => ({ calls: [] as unknown[][], waiting: [] as Row[], drafts: [] as Row[], activity: { ok: false, code: 'x' } as object, total: null as number | null, showing: false }));
vi.mock('@/editor/server/tenant-overview', () => ({
  loadTenantOverview: vi.fn(async (...args: unknown[]) => {
    load.calls.push(args);
    (args[1] as { onListed?: (ids: string[]) => void }).onListed?.([...load.waiting, ...load.drafts].map((entry) => entry.id));
    return {
      band: { heading: 'Staðan', tag: false, lastPublished: null, viewChanges: false, siteUrl: null },
      waiting: { ok: true, value: load.waiting },
      waitingTotal: load.total ?? load.waiting.length,
      showingWaiting: load.showing,
      drafts: { ok: true, value: load.drafts },
      draftsHeld: false,
      thumbs: new Map(),
      activity: load.activity,
      trashSoon: { ok: true, value: { count: 0, soonest: null } },
      status: { ok: false, code: 'x' },
    };
  }),
}));

// What waits besides entries (editor/server/home-people.ts); its lines are editor/home/__tests__/home-view.test.tsx's.
const together = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('@/editor/server/home-people', () => ({
  loadHomePeople: vi.fn(async (...args: unknown[]) => {
    together.calls.push(args);
    return { due: { ok: true, value: [] }, moreDue: false, stale: { ok: true, value: [] }, changes: { ok: true, value: [] }, changeThumbs: new Map(), agenda: { ok: true, value: [] }, links: { ok: true, value: { broken: 0, repaired: 0, newest: null } } };
  }),
}));
const notes = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('@/editor/server/people', () => ({
  readNewestNotes: vi.fn(async (...args: unknown[]) => {
    notes.calls.push(args);
    return { ok: true, value: new Map() };
  }),
}));
vi.mock('@/editor/here', () => ({ NoteVisit: ({ userId }: { userId: string }) => <i data-note-visit={userId} /> }));
vi.mock('@/editor/KeptPage', () => ({ KeptPage: ({ stamp }: { stamp: string }) => <i data-kept={stamp} /> }));

const missingAlt = vi.hoisted(() => ({ calls: [] as unknown[][], answer: 2 as number | null | Error }));
vi.mock('@/editor/server/alt-round', () => ({
  countWaitingAlts: vi.fn(async (...args: unknown[]) => {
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
  load.total = null;
  load.showing = false;
  missingAlt.calls = [];
  missingAlt.answer = 2;
  together.calls = [];
  notes.calls = [];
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
    expect(html).toMatch(/<p class="greet home-greet" tabindex="-1">(Góðan daginn|Gott kvöld|Gaman að sjá þig)\.<\/p>/);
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
      expect(await render()).toContain('<p class="greet home-greet" tabindex="-1">Gott kvöld, Jón-Gunnar.</p>');
    } finally {
      vi.useRealTimers();
    }
  });

  it('loads under the editor client, for the resolved tenant, at one instant', async () => {
    await render();
    expect(load.calls).toEqual([[client, { tenantId: ACTIVE.id, structure: [{ type: 'news', label: 'Fréttir' }], showWaiting: false, mediaPathOf: expect.any(Function), now: expect.any(Date), onListed: expect.any(Function) }]]);
  });

  it("counts the images in use that wait for an alt text, for the reminder, which opens the alt-text session", async () => {
    const html = await render();
    expect(missingAlt.calls).toEqual([[client, ACTIVE]]);
    expect(html).toContain('2 myndir bíða alt-texta');
    expect(html).toContain('href="/t/acme/assets/alt"');
  });

  it('says so when the count cannot be read, and still shows the page', async () => {
    missingAlt.answer = new Error('image_use_list: 42501');
    const html = await render();
    expect(html).not.toContain('myndir bíða alt-texta');
    expect(html).toContain(t.people.altsNotRead);
    expect(html).toContain('Staðan');
  });

  it('notes the visit, and asks for what others changed and the notes of the rows it lists', async () => {
    load.waiting = [row('e1', 'news')];
    load.drafts = [row('d1', 'news', 'draft')];
    expect(await render()).toContain('data-note-visit="u1"');
    expect(together.calls).toEqual([[client, { tenantId: ACTIVE.id, structure: [{ type: 'news', label: 'Fréttir' }], review: {}, mediaPathOf: expect.any(Function), now: expect.any(Date) }]]);
    expect(notes.calls).toEqual([[client, ACTIVE.id, ['e1', 'd1']]]);
  });

  it('has a stamp of its own at each drawing, by which a page Next kept is told from a new one', async () => {
    const stamps = [await render(), await render()].map((html) => /data-kept="([^"]+)"/.exec(html!)![1]);
    expect(stamps[0]).not.toBe(stamps[1]);
  });

  it('asks for the waiting entries only for the exact param', async () => {
    await render({ breytingar: '1' });
    await render({ breytingar: ['1'] });
    await render({ breytingar: '2' });
    expect(load.calls.map((call) => (call[1] as { showWaiting: boolean }).showWaiting)).toEqual([true, false, false]);
  });

  it('offers every waiting entry when more wait than are shown, and the way back in its own words', async () => {
    load.waiting = [row('e1', 'news')];
    load.total = 7;
    const some = await render();
    expect(some).toMatch(new RegExp(`<a[^>]*href="/t/acme\\?breytingar=1"[^>]*>${t.overview.showAll}</a>`));
    load.showing = true;
    const all = await render({ breytingar: '1' });
    expect(all).toMatch(new RegExp(`<a[^>]*href="/t/acme"[^>]*class="home-more"[^>]*>${t.overview.showFewer}</a>`));
    expect(all).not.toContain(t.entries.filter.clear);
    expect(all).not.toContain(t.overview.showAll);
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

  it("hands „Virkni“ the overview's page as it was read, and how what waits is listed", async () => {
    await render();
    await render({ breytingar: '1' });
    expect(streamed.activity).toMatchObject([{ showWaiting: false }, { showWaiting: true }]);
    expect((streamed.activity[0] as { activity: unknown }).activity).toBe(load.activity);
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
