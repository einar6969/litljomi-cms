import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AnalyticsView } from '@/editor/analytics/AnalyticsView';
import { shownEvents } from '@/editor/analytics/events';
import { tenantMetadata } from '@/editor/page-title';
import { withPageTitles } from '@/editor/server/top-pages';
import { t } from '@/i18n/is';
import { countedEvents, parseRange } from '@/lib/analytics/range';
import { loadAnalytics } from '@/lib/analytics/umami';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getAnalyticsEvents, getAnalyticsWebsiteId, getModule } from '@/modules/registry';
import { TopBar } from '@/ui/TopBar';

type Props = {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  return tenantMetadata((await params).tenant, (tenant) => (getAnalyticsWebsiteId(tenant.slug) ? t.analytics.title : null));
}

// „Tölfræði“ (decision 100): the site's figures, read from Litljómi's Umami on each request and
// never stored on the server (§1.3). The tenant is resolved here through api.my_tenants with the
// editor's session (the layout renders in parallel): a tenant the editor isn't a member of, one
// that doesn't exist, a suspended one and one whose module has no `analytics` all answer 404 before
// Umami is asked anything. The website id comes from that tenant's module alone; of the request,
// only `dagar` is read, and only as 7, 30 or 90. `analytics` is a static segment beside [type], so
// no content type may have that name (RESERVED_TYPE_NAMES); nor `tolfraedi`, the page's first
// address, which next.config.ts redirects here. Every page is rendered per request (the
// root layout), and the loader asks Umami with `no-store`.
//
// The page draws its frame at once and starts the request for its period without waiting for it:
// the promise of its figures goes to the view (AnalyticsView), which fills them in when they come,
// so a slow or failing Umami holds up nothing else. The view reads other periods from analytics/data,
// which authorizes each request as this page does, and holds what it read in memory for as long as
// it is open (decision 101). It is keyed by the tenant, so another tenant's view starts empty.
//
// Once Umami has answered, the period's pages are matched to the tenant's published entries, so the
// view can show a page by its title (ST-05; editor/server/top-pages.ts `withPageTitles`): one read of
// the Hub's own database, under the editor's session and for this tenant, which asks Umami nothing
// and can't fail the period. The route does the same, so a period reads alike whichever brought it.
export default async function AnalyticsPage({ params, searchParams }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant || !isActive(tenant)) notFound();
  const websiteId = getAnalyticsWebsiteId(tenant.slug);
  if (!websiteId) notFound();
  const range = parseRange((await searchParams).dagar);
  const requestedAt = Date.now();
  // Started first and not awaited; the editor's client is then made (it reads the request's cookies, no network).
  // The events counted are the module's, like the website's id (decision 122.8): nothing of them comes from the request.
  const named = getAnalyticsEvents(tenant.slug);
  const counted = shownEvents(named, t.analytics);
  const figures = loadAnalytics(websiteId, range, new Date(requestedAt), undefined, countedEvents(named?.events));
  const client = await createEditorClient();
  const result = figures.then((period) => withPageTitles(client, { tenantId: tenant.id, module: getModule(tenant.slug) }, period));
  return (
    <>
      <TopBar title={tenant.name} />
      <main className="page page-stats">
        <AnalyticsView key={tenant.id} tenantSlug={tenant.slug} initialRange={range} result={result} requestedAt={requestedAt} counted={counted} />
      </main>
    </>
  );
}
