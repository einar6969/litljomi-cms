import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

// Decision 100: who may see the „Tölfræði“ page, and what reaches Umami. The tenant comes from
// api.my_tenants (mocked here as `currentTenant`), the website id from its module (the registry);
// Umami is the global fetch, so any request to it is seen. What the view does with the figures is
// in editor/analytics/__tests__/AnalyticsView.test.tsx.

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
}));
vi.mock('@/ui/TopBar', () => ({ TopBar: ({ title }: { title: string }) => <header data-top-bar={title} /> }));
vi.mock('@/editor/StatusTabs', () => ({
  StatusTabs: ({ tabs }: { tabs: { label: string; href: string; current: boolean }[] }) => (
    <nav>
      {tabs.map((tab) => (
        <a key={tab.href} href={tab.href} aria-current={tab.current ? 'true' : undefined}>
          {tab.label}
        </a>
      ))}
    </nav>
  ),
}));
type Tenant = { id: string; slug: string; name: string; status: 'active' | 'suspended' };
const tenants = vi.hoisted(() => ({ bySlug: new Map<string, Tenant>() }));
vi.mock('@/lib/tenant', () => ({
  currentTenant: vi.fn(async (slug: string) => tenants.bySlug.get(slug) ?? null),
  isActive: (row: { status: string } | null) => row?.status === 'active',
}));
const SITE = '4ab8d9d1-4991-455d-bfa2-41afcc5a6219';
const OTHER = '00000000-0000-4000-8000-00000000beef';
const MODULE = vi.hoisted(() => ({ site: {} }));
vi.mock('@/modules/registry', () => ({
  getAnalyticsWebsiteId: (slug: string) => (slug === 'acme' || slug === 'named' || slug === 'paused' || slug === 'outsider' ? SITE : undefined),
  getModule: (slug: string) => (slug === 'acme' ? MODULE : undefined),
  // Decision 122.8: `named` has a module that names its events; the others have none.
  getAnalyticsEvents: (slug: string) => (slug === 'named' ? { events: [{ event: 'quote-started', label: 'Tilboðsferli hafið' }], heading: 'Aðgerðir gesta' } : undefined),
}));
// The editor's client, and the match of a period's pages to published entries (ST-05), which the
// route makes too: here it is seen to be asked, with what; what it does is in top-pages.test.ts.
const client = vi.hoisted(() => ({ editor: true }));
vi.mock('@/lib/supabase/server', () => ({ createEditorClient: vi.fn(async () => client) }));
const titles = vi.hoisted(() => ({ calls: [] as unknown[][], answer: null as unknown }));
vi.mock('@/editor/server/top-pages', () => ({
  withPageTitles: vi.fn(async (...args: unknown[]) => {
    titles.calls.push(args);
    return titles.answer ?? args[2];
  }),
}));

const { default: AnalyticsPage } = await import('../analytics/page');
const { AnalyticsView } = await import('@/editor/analytics/AnalyticsView');

const tenant = (slug: string, status: Tenant['status'] = 'active'): Tenant => ({ id: `id-${slug}`, slug, name: slug.toUpperCase(), status });
const fetchMock = vi.fn();

const page = (slug: string, searchParams: Record<string, string | string[] | undefined> = {}) => AnalyticsPage({ params: Promise.resolve({ tenant: slug }), searchParams: Promise.resolve(searchParams) });

/** Every element in a tree whose type is `type`. */
function find(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, type));
  if (!isValidElement<{ children?: ReactNode }>(node)) return [];
  return [...(node.type === type ? [node as ReactElement<Record<string, unknown>>] : []), ...find(node.props.children, type)];
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const umami = (url: URL) => {
  if (url.pathname.endsWith('/stats')) return json({ pageviews: 0, visitors: 0, visits: 0, bounces: 0, totaltime: 0, comparison: { pageviews: 0, visitors: 0, visits: 0, bounces: 0, totaltime: 0 } });
  if (url.pathname.endsWith('/pageviews')) return json({ pageviews: [], sessions: [] });
  return json([]);
};

beforeEach(() => {
  tenants.bySlug = new Map([
    ['acme', tenant('acme')],
    ['plain', tenant('plain')],
    ['named', tenant('named')],
    ['paused', tenant('paused', 'suspended')],
  ]);
  titles.calls = [];
  titles.answer = null;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: string) => umami(new URL(input)));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('UMAMI_API_URL', 'https://umami.test');
  vi.stubEnv('UMAMI_API_KEY', 'test-key');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the analytics page', () => {
  it.each([
    // 'outsider' has analytics in the registry but no membership row: only the membership check stops it.
    ['an opted-in tenant the editor is not a member of', 'outsider'],
    ['a tenant that does not exist', 'nobody'],
    ['a suspended tenant', 'paused'],
    ['a tenant whose module has no analytics', 'plain'],
  ])('answers 404 for %s, and Umami is never asked', async (_, slug) => {
    await expect(page(slug, { websiteId: OTHER, dagar: '7' })).rejects.toThrow('NOT_FOUND');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks Umami about the website of the tenant's module, whatever the request names, and hands the view the request", async () => {
    const element = await page('acme', { websiteId: OTHER, website: OTHER, path: '/admin', referrer: 'x', dagar: '7' });
    const [view] = find(element, AnalyticsView);
    expect(view?.props).toMatchObject({ tenantSlug: 'acme', initialRange: 7 });
    expect(await (view!.props.result as Promise<unknown>)).toMatchObject({ status: 'ok', data: { range: 7, totals: { visitors: 0 }, pages: [], referrers: [] } });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    for (const [input] of fetchMock.mock.calls) {
      const url = new URL(input as string);
      expect(url.origin).toBe('https://umami.test');
      expect(url.pathname.startsWith(`/api/websites/${SITE}/`)).toBe(true);
      expect(url.href).not.toContain(OTHER);
      for (const key of ['path', 'referrer', 'websiteId', 'website', 'dagar']) expect(url.searchParams.has(key)).toBe(false);
    }
  });

  it("hands the period's pages to the match with published entries, for this tenant and its module, and the view what comes back", async () => {
    const titled = { status: 'ok', data: { range: 7, pages: [{ name: '/frettir/a', visitors: 3, title: 'Frétt' }] } };
    titles.answer = titled;
    const element = await page('acme', { dagar: '7' });
    // Umami is asked before anything waits, and the frame does not wait for the match.
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(await (find(element, AnalyticsView)[0]!.props.result as Promise<unknown>)).toBe(titled);
    expect(titles.calls).toHaveLength(1);
    expect(titles.calls[0]!.slice(0, 2)).toEqual([client, { tenantId: 'id-acme', module: MODULE }]);
    expect(titles.calls[0]![2]).toMatchObject({ status: 'ok', data: { range: 7, pages: [], referrers: [] } });
    // The match asks Umami nothing: five requests a period, as before.
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  // Decision 122.8: the events counted are the module's, like the website's id.
  it('gives the view the three contact actions where the module names no events, and the figures count those', async () => {
    const view = find(await page('acme'), AnalyticsView)[0]!;
    expect(view.props.counted).toEqual({ heading: t.analytics.contacts, events: [{ event: 'form-submit', label: t.analytics.contactEvents['form-submit'] }, { event: 'tel-click', label: t.analytics.contactEvents['tel-click'] }, { event: 'mailto-click', label: t.analytics.contactEvents['mailto-click'] }] });
    expect(await (view.props.result as Promise<unknown>)).toMatchObject({ data: { contacts: [{ event: 'form-submit' }, { event: 'tel-click' }, { event: 'mailto-click' }] } });
  });

  it("gives the view the module's own events and heading where it names them, and the figures count those alone", async () => {
    const view = find(await page('named'), AnalyticsView)[0]!;
    expect(view.props.counted).toEqual({ heading: 'Aðgerðir gesta', events: [{ event: 'quote-started', label: 'Tilboðsferli hafið' }] });
    expect(await (view.props.result as Promise<unknown>)).toMatchObject({ data: { contacts: [{ event: 'quote-started', count: 0 }] } });
  });

  it('keys the view by the tenant, so another tenant starts with nothing held', async () => {
    expect(find(await page('acme'), AnalyticsView)[0]?.key).toBe('id-acme');
  });

  it.each([
    [undefined, 30],
    ['7', 7],
    ['90', 90],
    ['14', 30],
    [['7', '90'], 30],
    ['all', 30],
  ])('reads ?dagar=%j as %i days, and marks that tab', async (dagar, days) => {
    const element = await page('acme', { dagar });
    expect(find(element, AnalyticsView)[0]?.props.initialRange).toBe(days);
    const html = renderToStaticMarkup(element);
    expect(html).toContain(`<a href="/t/acme/analytics?dagar=${days}" aria-current="true">${days} dagar</a>`);
  });

  it("draws its whole frame without waiting for Umami: headings, tabs, dates, labels, the chart's frame and the lists' columns", async () => {
    // Umami never answers.
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    const html = renderToStaticMarkup(await page('acme', { dagar: '7' }));
    expect(html).toContain('<h1>Tölfræði</h1>');
    expect(html).toContain('data-state="loading"');
    expect(html).toContain('Sæki tölfræði…');
    for (const word of ['Gestir', 'Heimsóknir', 'Síðuflettingar', 'Á dag', 'Mest skoðuðu síðurnar', 'Hvaðan gestir koma', 'Haft samband', 'Síða', 'Vefur', 'Fyrirspurn send']) expect(html).toContain(word);
    expect(html).toContain('chart-wait');
    expect(html).not.toContain('analytics-notice');
  });
});
