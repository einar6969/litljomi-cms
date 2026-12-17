import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AnalyticsPanel, AnalyticsSkeleton } from '@/editor/analytics/AnalyticsPanel';
import { tenantMetadata } from '@/editor/page-title';
import { StatusTabs } from '@/editor/StatusTabs';
import { t } from '@/i18n/is';
import { parseRange, RANGE_DAYS } from '@/lib/analytics/umami';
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
// never stored (§1.3). The tenant is resolved here through api.my_tenants with the editor's session
// (the layout renders in parallel): a tenant the editor isn't a member of, one that doesn't exist,
// a suspended one and one whose module has no `analytics` all answer 404 before Umami is asked
// anything. The website id comes from that tenant's module alone; of the request, only `dagar` is
// read, and only as 7, 30 or 90. `tolfraedi` is a static segment beside [type], so no content type
// may have that name (RESERVED_TYPE_NAMES). The figures stream in their own Suspense boundary, so
// the page's frame shows at once and a slow or failing Umami holds up nothing else. Every page is
// rendered per request (the root layout), and the loader asks Umami with `no-store`.
export default async function AnalyticsPage({ params, searchParams }: Props) {
  const { tenant: slug } = await params;
  const tenant = await currentTenant(slug);
  if (!tenant || !isActive(tenant)) notFound();
  const websiteId = getAnalyticsWebsiteId(tenant.slug);
  if (!websiteId) notFound();
  const range = parseRange((await searchParams).dagar);
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  const tabs = RANGE_DAYS.map((days) => ({ label: t.analytics.days.replace('{n}', String(days)), href: `${tenantPath}/tolfraedi?dagar=${days}`, current: days === range }));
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
        <div className="list-bar">
          <StatusTabs label={t.analytics.ranges} tabs={tabs} />
        </div>
        <Suspense key={range} fallback={<AnalyticsSkeleton />}>
          <AnalyticsPanel websiteId={websiteId} range={range} />
        </Suspense>
      </main>
    </>
  );
}
