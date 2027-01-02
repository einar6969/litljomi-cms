import { supportsDocuments, supportsSvg } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SearchShortcut } from '@/editor/SearchShortcut';
import { StatusTabs } from '@/editor/StatusTabs';
import { SubmitOnChange } from '@/editor/media/SubmitOnChange';
import { AssetPanel } from '@/editor/media/AssetPanel';
import { LibraryByEntry } from '@/editor/media/LibraryByEntry';
import type { LibraryFile } from '@/editor/media/LibraryFiles';
import { LibrarySelect } from '@/editor/media/LibrarySelect';
import { isByEntry, libraryHref, LIBRARY_PAGE_SIZE, LIBRARY_SORTS, mayHideNewest, MAX_LIBRARY_PAGE, newestHref, parseLibraryState, SELECTION_SLOT_ID, type LibraryFilter, type LibraryState } from '@/editor/media/library-filter';
import { filesLine, formatBytes, formatUploadDate, unusedLine } from '@/editor/media/library-format';
import { LibraryUpload, UploadTrigger } from '@/editor/media/LibraryUpload';
import { placesLine } from '@/editor/media/alt-round';
import { AskForPhotos } from '@/editor/media/requests/AskForPhotos';
import { counted } from '@/editor/overview';
import { readPhotoRequests } from '@/editor/server/photo-requests';
import { countWaitingAlts } from '@/editor/server/alt-round';
import { featureEnabled } from '@/editor/server/feature-switch';
import { assetUse, countLibraryFiles, loadLibraryByEntry, loadLibraryFile, loadLibraryFiles, loadLibrarySummary, loadUsageCounts, type ListedFile } from '@/editor/server/library';
import { readFilePublication } from '@/editor/media/publication-reads';
import { MAX_QUERY_LENGTH } from '@/editor/entry-list-filter';
import { entryName } from '@/editor/entry-name';
import { entryHref } from '@/editor/entry-url';
import { tenantMetadata } from '@/editor/page-title';
import { t } from '@/i18n/is';
import { currentUser } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule } from '@/modules/registry';
import { HelpLink } from '@/ui/HelpLink';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { SearchField } from '@/ui/SearchField';
import { TopBar } from '@/ui/TopBar';
import { Cloud } from '@/ui/Wordmark';

type Props = {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  const { tenant } = await params;
  return tenantMetadata(tenant, () => libraryTitle(tenant));
}

const FILTER_LABELS: Record<LibraryFilter, string> = {
  'missing-alt': t.library.filter.missingAlt,
  unused: t.library.filter.unused,
  images: t.library.filter.images,
  documents: t.library.filter.documents,
};

/** Whether the tenant's module takes PDFs (LB-32): the library's name, filters and upload follow it. */
const takesDocuments = (slug: string) => supportsDocuments(getModule(slug) ?? { types: [] });
const libraryTitle = (slug: string) => (takesDocuments(slug) ? t.library.titleDocuments : t.library.title);

// The media library (docs-1.0:docs/plans/media-library.md section 6, slices L4 and L5): all of a tenant's
// files, newest first, in a grid or a table, or under the entries that use them (MD-05), with a search, two quick filters, a sort and a page
// of 60 at a time; a file's details in a panel beside them (`?file=`), and an upload of several
// files at once, after which the view in use is read again as it was. Rendered on the server with the state in the URL, like the entry list, so a view
// can be reloaded and shared and the search works before JavaScript loads. The tenant is resolved
// through api.my_tenants; every read uses the editor's session and names the tenant, so RLS
// decides what is listed (editor/server/library.ts). Rendering never writes: thumbnails a file
// lacks are asked for from the browser. `assets` is a static segment beside [type], so no content
// type may be named "assets" (the module registry's tests check this).
export default async function LibraryPage({ params, searchParams }: Props) {
  const { tenant: slug } = await params;
  const state = parseLibraryState(await searchParams);
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const client = await createEditorClient();
  const base = `/t/${encodeURIComponent(tenant.slug)}/assets`;
  const href = (change: Partial<LibraryState>) => libraryHref(base, state, change);
  const documents = takesDocuments(tenant.slug);
  const title = documents ? t.library.titleDocuments : t.library.title;

  const tabFilters: (LibraryFilter | null)[] = documents ? [null, 'images', 'documents', 'missing-alt', 'unused'] : [null, 'missing-alt', 'unused'];
  // The automatic releases word the panel's note and decide whether the line after a save and the
  // cards' badges say where a change is (stage 6); the undo has its own switch. Both fail closed (off),
  // and so does a failed read of the badges: no card has one.
  const byEntry = isByEntry(state);
  const [summary, listed, detail, counts, autoReleases, undo, badgeRows, waitingAlts, { offered: asksForPhotos, requests }, { id: userId }] = await Promise.all([
    loadLibrarySummary(client, tenant.id),
    byEntry ? loadLibraryByEntry(client, tenant.id, state) : loadLibraryFiles(client, tenant.id, state),
    state.file === null ? null : loadLibraryFile(client, tenant.id, state.file),
    // By entry, a search also finds a file by its entry's title and a file stands under each of its
    // entries, which a count of files does not follow: the tabs then have none, the sections their own.
    // Nor under „Ónotaðar“, which lists files but leads back to the entries.
    state.view === 'entries' ? tabFilters.map(() => null) : countLibraryFiles(client, tenant.id, state.q, tabFilters),
    featureEnabled(client, 'shared_releases', tenant.id),
    state.file === null ? false : featureEnabled(client, 'asset_undo', tenant.id),
    readFilePublication(client, tenant.id).catch(() => null),
    countWaitingAlts(client, tenant).catch(() => null),
    // Where the switch `photo_request` is on: the button that asks, and the way to what was sent.
    readPhotoRequests(client, tenant.id),
    currentUser(),
  ]);
  const tabs = tabFilters.map((filter, i) => ({
    label: filter === null ? t.entries.filter.all : FILTER_LABELS[filter],
    count: counts[i],
    href: href({ filter, page: 1, file: null }),
    current: state.filter === filter,
  }));
  const usageCounts = 'files' in listed && state.view === 'list' ? await loadUsageCounts(client, tenant.id, listed.files.map((f) => f.id)) : null;
  const shown = (f: ListedFile): LibraryFile => ({
    id: f.id,
    href: href({ file: f.id }),
    filename: f.filename,
    mime: f.mime,
    kind: f.kind,
    alt: f.default_alt?.trim() ? f.default_alt : null,
    width: f.width,
    height: f.height,
    bytes: f.bytes,
    createdAt: f.created_at,
    uploaded: formatUploadDate(f.created_at),
    thumbUrl: f.thumb_path === null ? null : (listed.thumbUrls.get(f.thumb_path) ?? null),
    usage: usageCounts?.get(f.id) ?? null,
  });
  const files = 'files' in listed ? listed.files.map(shown) : [];
  const entries =
    'entries' in listed
      ? listed.entries.map((e) => ({
          entryId: e.entryId,
          href: entryHref(tenant.slug, e.type, { id: e.entryId }),
          ...entryName(tenant.slug, e.type, e.title),
          count: e.whole ? e.files.length : null,
          files: e.files.map(shown),
        }))
      : [];
  const badges = autoReleases && badgeRows !== null ? { tenantId: tenant.id, rows: badgeRows } : undefined;

  const photosWaiting = Array.isArray(requests) ? requests.reduce((sum, request) => sum + request.waiting, 0) : 0;
  const requestsLine = requests === 'unread' ? t.photoRequests.notRead : photosWaiting > 0 ? counted(photosWaiting, t.photoRequests.waiting) : requests?.length ? counted(requests.length, t.photoRequests.listed) : null;

  const empty = summary.files === 0;
  const openFile = detail === null ? null : state.file;
  const closeHref = href({ file: null });

  return (
    <>
      <TopBar title={tenant.name} />
      <main className={detail ? 'page page-lib has-file' : 'page page-lib'}>
        <SearchShortcut inputId="library-search" />
        <PageHeader
          title={title}
          actions={
            <>
              {asksForPhotos ? <AskForPhotos tenantSlug={tenant.slug} userId={userId} /> : null}
              <LibraryUpload
                tenantId={tenant.id}
                tenantSlug={tenant.slug}
                documents={documents}
                svg={supportsSvg(getModule(tenant.slug) ?? { types: [] })}
                newestHref={newestHref(base, state)}
                narrowed={mayHideNewest(state)}
                showButton={!empty}
              />
            </>
          }
        >
          {empty ? null : (
            <p className="lede" data-testid="library-summary">
              {filesLine(summary.files)}
              {summary.unused > 0 ? ` · ${unusedLine(summary.unused)}` : null} · {formatBytes(summary.bytes)}
              <span className="lib-drop-hint"> · {t.library.dropHint}</span>
              {' · '}
              <HelpLink topic="library" />
            </p>
          )}
          {waitingAlts ? (
            <p className="lib-alts" data-testid="library-alts">
              {placesLine(waitingAlts)}{' '}
              <Link href={`${base}/alt`} className="lnk" prefetch={false}>
                {t.library.alts.write}
              </Link>
            </p>
          ) : null}
          {requestsLine ? (
            <p className="lib-alts" data-testid="library-requests">
              {requestsLine}
              {requests === 'unread' ? ' ' : '. '}
              <Link href={`${base}/requests`} className="lnk" prefetch={false} aria-label={`${t.photoRequests.see}: ${t.photoRequests.title}`}>
                {t.photoRequests.see}
              </Link>
            </p>
          ) : null}
        </PageHeader>
        {empty ? null : (
          <div className="list-bar lib-tools">
            <StatusTabs label={t.library.filter.label} tabs={tabs} />
            <div className="list-tools">
            <form role="search" aria-label={t.entries.filter.label} method="get" action={base} className="list-find">
              <SearchField id="library-search" name="q" label={t.library.search} placeholder={t.library.searchShort} maxLength={MAX_QUERY_LENGTH} defaultValue={state.q} shortcut />
              {state.filter ? <input type="hidden" name="filter" value={state.filter} /> : null}
              {state.view !== 'grid' ? <input type="hidden" name="view" value={state.view} /> : null}
              {byEntry ? (
                // The entries have an order of their own; the files' is kept for the other views.
                state.sort !== 'newest' ? <input type="hidden" name="sort" value={state.sort} /> : null
              ) : (
                <>
                  <label htmlFor="library-sort" className="sr-only">
                    {t.library.sort.label}
                  </label>
                  <SubmitOnChange id="library-sort" name="sort" defaultValue={state.sort} options={LIBRARY_SORTS.map((sort) => ({ value: sort, label: t.library.sort[sort] }))} />
                </>
              )}
            </form>
            {state.q ? (
              <Link href={href({ q: '', page: 1, file: null })} className="list-clear">
                {t.entries.filter.clear}
              </Link>
            ) : null}
            <span className="views">
              <Link href={href({ view: 'grid', page: 1 })} className="icbtn" aria-label={t.library.view.grid} aria-current={state.view === 'grid' ? 'true' : undefined}>
                <Icon name="grid" />
              </Link>
              <Link href={href({ view: 'list', page: 1 })} className="icbtn" aria-label={t.library.view.list} aria-current={state.view === 'list' ? 'true' : undefined}>
                <Icon name="bulletList" />
              </Link>
              <Link href={href({ view: 'entries', page: 1 })} className="icbtn" aria-label={t.library.view.entries} aria-current={state.view === 'entries' ? 'true' : undefined}>
                <Icon name="layers" />
              </Link>
            </span>
            </div>
            <div id={SELECTION_SLOT_ID} className="lib-select-slot" />
          </div>
        )}
        <div className={detail ? 'lib has-panel' : 'lib'}>
          <div className="lib-main">
            {empty ? (
              <div className="card empty">
                <Cloud />
                <p>
                  <strong>{t.library.empty}</strong> {t.library.emptyBody}
                </p>
                <UploadTrigger />
              </div>
            ) : files.length + entries.length === 0 ? (
              <div className="card empty">
                <p>{t.library.none}</p>
                <Link href={libraryHref(base, { ...state, q: '', filter: null, page: 1, file: null })} className="inline-flex min-h-[44px] items-center px-2">
                  {t.entries.filter.clear}
                </Link>
              </div>
            ) : (
              <>
                {byEntry ? (
                  <LibraryByEntry entries={entries} activeId={openFile} publication={badges} />
                ) : (
                  <LibrarySelect tenantSlug={tenant.slug} view={state.view} files={files} activeId={openFile} publication={badges} />
                )}
                {listed.hasMore && state.page < MAX_LIBRARY_PAGE ? (
                  <Link href={href({ page: state.page + 1, file: null })} className="btn btn-line lib-more" scroll={false}>
                    {t.library.more}
                  </Link>
                ) : listed.hasMore ? (
                  <Notice tone="info">{t.library.capped.replace('{n}', String(MAX_LIBRARY_PAGE * LIBRARY_PAGE_SIZE))}</Notice>
                ) : null}
              </>
            )}
          </div>
          {detail ? (
            <AssetPanel
              key={detail.file.id}
              file={detail.file}
              url={detail.url}
              usage={detail.usage.map((row) => assetUse(row, tenant.slug, detail.proof, autoReleases ? detail.publication : undefined))}
              originalHref={`${base}/${detail.file.id}/original`}
              closeHref={closeHref}
              trash={{ tenantSlug: tenant.slug, libraryHref: closeHref }}
              autoReleases={autoReleases}
              tenantId={tenant.id}
              publication={detail.publication}
              undo={undo}
            />
          ) : null}
        </div>
      </main>
    </>
  );
}
