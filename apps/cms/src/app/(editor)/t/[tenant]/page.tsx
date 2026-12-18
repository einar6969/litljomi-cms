import { givenNameOf, previewMediaPath } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ACTIVITY_DAYS, buildActivity } from '@/editor/activity';
import { HomeCard, HomeCardLoading } from '@/editor/analytics/HomeCard';
import { HomeView } from '@/editor/home/HomeView';
import { Activity, Editors, type People } from '@/editor/home/People';
import { overviewTypes, parseChangesParam } from '@/editor/overview';
import { tenantMetadata } from '@/editor/page-title';
import { countLibraryFiles } from '@/editor/server/library';
import { loadTenantOverview } from '@/editor/server/tenant-overview';
import { resolveTopPages } from '@/editor/server/top-pages';
import { structureLabel } from '@/editor/structure';
import { t } from '@/i18n/is';
import { loadSummary } from '@/lib/analytics/umami';
import { currentUser } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getAnalyticsWebsiteId, getModule, getType } from '@/modules/registry';
import { tenantPeopleAsEditor } from '@/privileged/editors/people-route';
import { TopBar } from '@/ui/TopBar';

type Props = {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  return tenantMetadata((await params).tenant, () => t.tenant.home);
}

// A tenant's start page (I.2, Einar, 2026-12-18). The tenant is resolved through api.my_tenants with
// the editor's session; a suspended tenant renders nothing here (the layout shows its notice) and
// nothing is read. Three things start at once and wait for nothing else:
// - the overview's database reads (editor/server/tenant-overview.ts), which the page awaits;
// - the names of the tenant's editors (privileged/editors/people-route: the session and the tenant are
//   checked before any secret-key lookup), awaited only by the timeline and „Ritstjórar“;
// - where the module names its website, the 30 days' figures from Umami (three requests, umami.ts
//   `loadSummary`), awaited only by the figures' card, which then matches the most visited pages to
//   published entries (editor/server/top-pages.ts).
// Each streams in its own Suspense boundary, so a slow Umami or Auth holds up only its own part.
export default async function TenantHome({ params, searchParams }: Props) {
  const { tenant: slug } = await params;
  const { breytingar } = await searchParams;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const manifest = getModule(tenant.slug);
  const structure = manifest?.structure ?? [];
  const now = new Date();
  const websiteId = getAnalyticsWebsiteId(tenant.slug);
  const summary = websiteId && manifest ? loadSummary(websiteId, now) : null;
  const people: Promise<People> = tenantPeopleAsEditor(tenant.slug).then(
    (answer) => (answer.ok ? answer : { ok: false as const }),
    () => ({ ok: false as const }),
  );
  const client = await createEditorClient();
  const mediaPathOf = (type: string) => {
    const found = getType(tenant.slug, type);
    return found ? previewMediaPath(found) : null;
  };
  // The library's own „Alt vantar“ filter, as a head count; null if unread.
  const [{ name }, overview, [missingAlt]] = await Promise.all([
    currentUser(),
    loadTenantOverview(client, { tenantId: tenant.id, structure, showWaiting: parseChangesParam(breytingar), mediaPathOf, now }),
    countLibraryFiles(client, tenant.id, '', ['missing-alt']).catch(() => [null]),
  ]);
  // A waiting entry can be of a type outside the structure, so the module has the last word.
  const typeLabel = (type: string) => structureLabel(structure, type) ?? getType(tenant.slug, type)?.label;
  const shown = new Set([...(overview.waiting.ok ? overview.waiting.value : []), ...(overview.drafts.ok ? overview.drafts.value : [])].map((e) => e.id));
  const days = buildActivity(
    {
      publications: overview.publications.ok ? overview.publications.value : [],
      saves: overview.saves.ok ? overview.saves.value : [],
      trash: overview.trash.ok ? overview.trash.value : [],
    },
    { exclude: shown, since: new Date(now.getTime() - ACTIVITY_DAYS * 86_400_000) },
  );
  const newTypes = overviewTypes(structure).list.map(({ type, label }) => ({ type, label }));
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  return (
    <>
      <TopBar title={t.app.title} home />
      <main className="page page-home">
        <HomeView
          tenantSlug={tenant.slug}
          tenantId={tenant.id}
          tenantName={tenant.name}
          givenName={name ? givenNameOf(name) : null}
          structure={structure}
          typeLabel={typeLabel}
          newTypes={newTypes}
          overview={overview}
          missingAlt={missingAlt ?? null}
          now={now}
          analytics={
            summary && manifest ? (
              <Suspense fallback={<HomeCardLoading />}>
                <HomeCard
                  summary={summary}
                  resolve={(pages) => resolveTopPages(client, { tenantId: tenant.id, tenantSlug: tenant.slug, module: manifest, mediaPathOf }, pages)}
                  tenantSlug={tenant.slug}
                  analyticsHref={`${tenantPath}/analytics`}
                />
              </Suspense>
            ) : null
          }
          activity={
            <Suspense fallback={<section className="home-card home-activity" aria-busy="true" />}>
              <Activity days={days} peoplePromise={people} tenantSlug={tenant.slug} structure={structure} typeLabel={typeLabel} thumbs={overview.thumbs} now={now} />
            </Suspense>
          }
          editors={
            <Suspense fallback={null}>
              <Editors peoplePromise={people} tenantSlug={tenant.slug} />
            </Suspense>
          }
        />
      </main>
    </>
  );
}
