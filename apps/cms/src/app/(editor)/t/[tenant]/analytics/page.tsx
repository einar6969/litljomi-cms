import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AnalyticsView } from '@/editor/analytics/AnalyticsView';
import { tenantMetadata } from '@/editor/page-title';
import { t } from '@/i18n/is';
import { parseRange } from '@/lib/analytics/range';
import { startAnalytics } from '@/lib/analytics/umami';
import { currentTenant, isActive } from '@/lib/tenant';
import { getAnalyticsWebsiteId } from '@/modules/registry';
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
// its two parts' promises (the overview's figures, then the lists') go to the view (AnalyticsView),
// which fills each as it comes, so a slow or failing Umami holds up nothing else. The view reads other periods from analytics/data, which
// authorizes each request as this page does, and holds what it read in memory for as long as it is
// open (decision 101). It is keyed by the tenant, so another tenant's view starts empty.
export default async function AnalyticsPage({ params, searchParams }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant || !isActive(tenant)) notFound();
  const websiteId = getAnalyticsWebsiteId(tenant.slug);
  if (!websiteId) notFound();
  const range = parseRange((await searchParams).dagar);
  const requestedAt = Date.now();
  const { summary, details } = startAnalytics(websiteId, range, new Date(requestedAt));
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  return (
    <>
      <TopBar title={tenant.name} crumbs={[{ label: tenant.name, href: tenantPath }, { label: t.analytics.title }]} />
      <main className="page page-stats">
        <div className="head">
          <div className="head-t">
            <h1>{t.analytics.title}</h1>
            <p className="lede">{t.analytics.lede}</p>
          </div>
        </div>
        <AnalyticsView key={tenant.id} tenantSlug={tenant.slug} initialRange={range} summary={summary} details={details} requestedAt={requestedAt} />
      </main>
    </>
  );
}
