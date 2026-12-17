import { isValidElement, Suspense, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Decision 100: who may see the „Tölfræði“ page, and what reaches Umami. The tenant comes from
// api.my_tenants (mocked here as `currentTenant`), the website id from its module (the registry);
// Umami is the global fetch, so any request to it is seen.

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
vi.mock('@/modules/registry', () => ({
  getAnalyticsWebsiteId: (slug: string) => (slug === 'acme' || slug === 'paused' || slug === 'outsider' ? SITE : undefined),
  getModule: () => undefined,
}));

const { default: AnalyticsPage } = await import('../tolfraedi/page');
const { AnalyticsPanel } = await import('@/editor/analytics/AnalyticsPanel');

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
    ['paused', tenant('paused', 'suspended')],
  ]);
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

  it('asks Umami about the website of the tenant\'s module, whatever the request names', async () => {
    const element = await page('acme', { websiteId: OTHER, website: OTHER, path: '/admin', referrer: 'x', dagar: '7' });
    const [panel] = find(element, AnalyticsPanel);
    expect(panel?.props).toEqual({ websiteId: SITE, range: 7 });
    // The panel itself, as React would render it in its Suspense boundary.
    renderToStaticMarkup(await AnalyticsPanel(panel!.props as { websiteId: string; range: 7 }));
    expect(fetchMock).toHaveBeenCalledTimes(5);
    for (const [input] of fetchMock.mock.calls) {
      const url = new URL(input as string);
      expect(url.origin).toBe('https://umami.test');
      expect(url.pathname.startsWith(`/api/websites/${SITE}/`)).toBe(true);
      expect(url.href).not.toContain(OTHER);
      for (const key of ['path', 'referrer', 'websiteId', 'website', 'dagar']) expect(url.searchParams.has(key)).toBe(false);
    }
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
    expect(find(element, AnalyticsPanel)[0]?.props.range).toBe(days);
    const html = renderToStaticMarkup(element);
    expect(html).toContain(`<a href="/t/acme/tolfraedi?dagar=${days}" aria-current="true">${days} dagar</a>`);
  });

  it('shows its frame at once and the figures in a Suspense boundary, without asking Umami for the frame', async () => {
    const element = await page('acme');
    expect(fetchMock).not.toHaveBeenCalled();
    const [boundary] = find(element, Suspense);
    expect(find(boundary?.props.children as ReactNode, AnalyticsPanel)).toHaveLength(1);
    const fallback = renderToStaticMarkup(boundary!.props.fallback as ReactElement);
    expect(fallback).toContain('data-testid="analytics-loading"');
    expect(fallback).toContain('Sæki tölfræði…');
    // The frame without the boundary: its heading and tabs, with nothing from Umami.
    const frame = find(element, 'main')[0]!;
    const shell = { ...frame, props: { ...frame.props, children: (frame.props.children as ReactNode[]).filter((child) => !(isValidElement(child) && child.type === Suspense)) } };
    expect(renderToStaticMarkup(shell as ReactElement)).toContain('<h1>Tölfræði</h1>');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the analytics panel', () => {
  it('says calmly that the figures could not be read, in its own place', async () => {
    fetchMock.mockImplementation(async () => new Response('down', { status: 502 }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const html = renderToStaticMarkup(await AnalyticsPanel({ websiteId: SITE, range: 30 }));
    expect(html).toContain('Ekki tókst að sækja tölfræðina. Reyndu aftur eftir smástund.');
    expect(html).toContain('note-warning');
  });

  it('says that the figures are not connected when Umami is not configured, and asks nothing', async () => {
    vi.stubEnv('UMAMI_API_KEY', '');
    const html = renderToStaticMarkup(await AnalyticsPanel({ websiteId: SITE, range: 30 }));
    expect(html).toContain('Tölfræðin er ekki tengd enn.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says that a period with no visits, pages or referring sites has none', async () => {
    const html = renderToStaticMarkup(await AnalyticsPanel({ websiteId: SITE, range: 30 }));
    expect(html).toContain('Engar heimsóknir á tímabilinu.');
    expect(html).toContain('Engar síður skoðaðar á tímabilinu.');
    expect(html).toContain('Engir gestir komu af öðrum vefjum á tímabilinu.');
  });
});
