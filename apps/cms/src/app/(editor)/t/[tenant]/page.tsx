import { randomUUID } from 'node:crypto';
import { givenNameOf, helpTopics, previewMediaPath } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { HomeCard, HomeCardLoading } from '@/editor/analytics/HomeCard';
import { HomeView } from '@/editor/home/HomeView';
import { LINKS_COOKIE } from '@/editor/home/links-line';
import { Activity, Editors, type People } from '@/editor/home/People';
import { parseChangesParam } from '@/editor/overview';
import { tenantMetadata } from '@/editor/page-title';
import { NoteVisit } from '@/editor/here';
import { KeptPage } from '@/editor/KeptPage';
import { countWaitingAlts } from '@/editor/server/alt-round';
import { loadHomePeople } from '@/editor/server/home-people';
import { readWaitingPhotos } from '@/editor/server/photo-requests';
import { readNewestNotes } from '@/editor/server/people';
import { loadTenantOverview } from '@/editor/server/tenant-overview';
import { resolveTopPages } from '@/editor/server/top-pages';
import { homeEntryTypes, structureLabel } from '@/editor/structure';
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
//   checked before any secret-key lookup), awaited only by „Virkni“, „Ritstjórar“
//   and the names on notes and changes;
// - where the module names its website, the 30 days' figures from Umami (three requests, umami.ts
//   `loadSummary`), awaited only by the figures' card, which then matches the most visited pages to
//   published entries (editor/server/top-pages.ts).
// Each streams in its own Suspense boundary, so a slow Umami or Auth holds up only its own part. The names
// that stand on notes and changes wait the same way, each where it stands.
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
  const showWaiting = parseChangesParam(breytingar);
  const mediaPathOf = (type: string) => {
    const found = getType(tenant.slug, type);
    return found ? previewMediaPath(found) : null;
  };
  // The newest note on each row: started as soon as the overview knows its rows.
  let noted: ReturnType<typeof readNewestNotes> = Promise.resolve({ ok: true as const, value: new Map() });
  // The images in drafts that wait for an alt text, as a head count; null if unread.
  const [{ id: userId, name }, overview, missingAlt, together, photos] = await Promise.all([
    currentUser(),
    loadTenantOverview(client, { tenantId: tenant.id, structure, showWaiting, mediaPathOf, now, onListed: (ids) => (noted = readNewestNotes(client, tenant.id, ids)) }),
    countWaitingAlts(client, tenant).catch(() => null),
    // With what others changed: read here, before `<NoteVisit>` below says that the reader came.
    loadHomePeople(client, { tenantId: tenant.id, structure, review: manifest?.review ?? {}, mediaPathOf, now }),
    readWaitingPhotos(client, tenant.id),
  ]);
  const notes = await noted;
  // A waiting entry can be of a type outside the structure, so the module has the last word.
  const typeLabel = (type: string) => structureLabel(structure, type) ?? getType(tenant.slug, type)?.label;
  const newTypes = homeEntryTypes(structure);
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  return (
    <>
      <TopBar title={t.app.title} />
      <main className="page page-home">
        <NoteVisit tenantSlug={tenant.slug} userId={userId} />
        {/* A stamp for this drawing: after „back“ a page Next kept is read again. */}
        <KeptPage stamp={randomUUID()} />
        <HomeView
          together={together}
          notes={notes}
          peoplePromise={people}
          showAll={showWaiting}
          linksSeen={(await cookies()).get(LINKS_COOKIE)?.value}
          has={{ alts: manifest ? helpTopics(manifest).includes('images') : false, review: Object.keys(manifest?.review ?? {}).length > 0 }}
          tenantSlug={tenant.slug}
          tenantId={tenant.id}
          userId={userId}
          tenantName={tenant.name}
          givenName={name ? givenNameOf(name) : null}
          structure={structure}
          typeLabel={typeLabel}
          newTypes={newTypes}
          overview={overview}
          missingAlt={missingAlt}
          photos={photos}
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
              <Activity activity={overview.activity} peoplePromise={people} tenantSlug={tenant.slug} structure={structure} typeLabel={typeLabel} showWaiting={showWaiting} now={now} />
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
