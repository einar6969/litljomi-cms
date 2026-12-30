import { entryViews, isManuallyOrdered, isSingleton, listWorkspaceOf, previewMediaPath, structureItems } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import Form from 'next/form';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ChangedDot, ChangedMark } from '@/editor/ChangedMark';
import { TypeReviewLine } from '@/editor/ConfirmType';
import { NoteVisit } from '@/editor/here';
import { NewEntryButton } from '@/editor/NewEntryButton';
import { dayDistance, namedAs } from '@/editor/people';
import { readChanges, readReviews } from '@/editor/server/people';
import { tenantPeopleAsEditor } from '@/privileged/editors/people-route';
import { OpenSingleton } from '@/editor/OpenSingleton';
import { entryHref, entrySiteUrl } from '@/editor/entry-url';
import { entrySummary, WaitingSummary, type ListRow } from '@/editor/EntryCells';
import { EntryCollection } from '@/editor/EntryCollection';
import type { SortHeadings } from '@/editor/EntryTable';
import { SubmitOnChange } from '@/editor/media/SubmitOnChange';
import { chosenView, VIEW_COOKIE } from '@/editor/entry-view';
import { ReturnMark } from '@/editor/ReturnMark';
import { TAKEN_PARAM } from '@/editor/replaced';
import { RESTORED_PARAM } from '@/editor/revisions';
import { entryPill, formatOverviewTime, usableSiteUrl } from '@/editor/overview';
import { ListWorkspaceTabs } from '@/editor/ListWorkspaceTabs';
import { entryEditor, introEditor, liveSingletonId, loadEntry } from '@/editor/server/entry-page';
import { loadPublishProof } from '@/editor/server/tenant-overview';
import { tenantMetadata } from '@/editor/page-title';
import { SearchShortcut } from '@/editor/SearchShortcut';
import { StatusTabs } from '@/editor/StatusTabs';
import { structureLabel } from '@/editor/structure';
import {
  applyEntryListFilter,
  asChosen,
  bothSorts,
  entryListHref,
  isFiltered,
  LIST_PAGE_SIZE,
  MAX_LIST_PAGE,
  MAX_QUERY_LENGTH,
  nextSort,
  orderEntryList,
  parseEntryListState,
  sortInForce,
  sortValue,
  STATUS_FILTERS,
  type EntrySort,
  type FilterableQuery,
  type SortKey,
  type StatusFilter,
} from '@/editor/entry-list-filter';
import { t } from '@/i18n/is';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { SearchField } from '@/ui/SearchField';
import { TopBar } from '@/ui/TopBar';
import { Cloud } from '@/ui/Wordmark';
import { requireUserId } from '@/lib/auth/session';
import { formatDate, formatDateTime } from '@/lib/icelandic-date';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';
import { featureEnabled } from '@/editor/server/feature-switch';

type Props = {
  params: Promise<{ tenant: string; type: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type Row = {
  id: string;
  slug: string | null;
  first_published_at: string | null;
  archived_at: string | null;
  title: string | null;
  sort_at: string | null;
  preview_detail?: string | null;
  status: keyof typeof t.entries.statuses;
  updated_at: string;
};

/** A head-only count of api.entry_list that the list's filter can narrow (entry-list-filter.ts). */
type CountQuery = FilterableQuery<CountQuery> & PromiseLike<{ count: number | null; error: unknown }>;


const FILTER_LABELS: Record<StatusFilter, string> = { ...t.entries.statuses, unpublished: t.entries.filter.unpublished };

/** A choice in the order menu, by its column's name: a text by its letters, a date by its age, a status by what comes first. */
function sortLabel({ key, dir }: EntrySort, column: string): string {
  const s = t.entries.sort;
  if (key === 'status') return dir === 'asc' ? s.drafts : s.live;
  if (key === 'title' || key === 'detail') return (dir === 'asc' ? s.asc : s.desc).replace('{label}', column);
  return (dir === 'asc' ? s.oldest : s.newest).replace('{label}', column);
}

/** The type's name in the editor: its label in the module's navigation, else the type's own. */
const typeHeading = (tenantSlug: string, typeName: string): string | null => {
  const type = getType(tenantSlug, typeName);
  return type ? (structureLabel(getModule(tenantSlug)!.structure, type.name) ?? type.label) : null;
};

// For a singleton type too, the title is the label alone: it never reads the entry.
export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  const { tenant, type } = await params;
  return tenantMetadata(tenant, (resolved) => typeHeading(resolved.slug, type));
}

// The entries of one content type, newest edit first, or for a manually ordered type (A12, §5.1)
// in the order the site shows, which the editor changes here; a column's heading, or a menu where there
// are none, puts them in another order for looking (NV-02), and „Sýna fleiri“ shows the next 200
// (NV-05). The tenant is resolved through
// api.my_tenants and the type must be in its module; the rows come from api.entry_list under the
// editor's session, so RLS decides what is listed. The title search, status filter (M2-10), order and page are
// in the URL, sent by a plain GET form, so they work before the page's JavaScript has loaded. A
// singleton type has no list: its page is the type's one entry, shown here at the type's address
// (the same editor as at the entry's own address, editor/server/entry-page.tsx). The entry is
// looked up with a plain select, so rendering or prefetching this page creates nothing; only when
// there is none yet does the page hand over to OpenSingleton, whose action creates it (§10.1).
export default async function EntryListPage({ params, searchParams }: Props) {
  const { tenant: slug, type: typeName } = await params;
  const query = await searchParams;
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const type = getType(tenant.slug, typeName);
  if (!type) notFound();
  const manifest = getModule(tenant.slug)!;
  const heading = typeHeading(tenant.slug, type.name)!;
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  const place = listWorkspaceOf(manifest, type.name);
  const bar = <TopBar title={tenant.name} />;
  const placeTabs = place ? (
    <ListWorkspaceTabs label={place.workspace} tabs={place.items.map((item) => ({ label: item.label, href: `${tenantPath}/${encodeURIComponent(item.type)}`, current: item.type === type.name }))} />
  ) : null;
  if (isSingleton(manifest, type.name)) {
    const client = await createEditorClient();
    // Auth's check of the editor, for the form, runs beside the lookup. It is looked at only when
    // there is an entry to show: without one the page is as it was, and the action checks.
    const userRead = requireUserId(client);
    userRead.catch(() => undefined);
    const entryId = await liveSingletonId(client, tenant.id, type.name);
    if (entryId !== null) {
      const userId = await userRead;
      const loaded = await loadEntry(slug, type.name, entryId);
      // Gone, or in the trash, between the two reads: as when there is none. And only an entry marked
      // a singleton is the type's page: for a lone ordinary entry the action answers, as it always has.
      if (loaded && loaded.entry.status !== 'archived' && loaded.entry.singleton === true) {
        return entryEditor({ tenant, type, client, userId, loaded, restored: query[RESTORED_PARAM], taken: query[TAKEN_PARAM] });
      }
    }
    return (
      <>
        {bar}
        <main className="page">
          <PageHeader title={heading} />
          <OpenSingleton tenantSlug={tenant.slug} type={type.name} />
        </main>
      </>
    );
  }
  const client = await createEditorClient();
  // The single page that introduces this list on the site, edited here above its rows.
  const item = structureItems(manifest).find((i) => i.type === type.name);
  const intro = item?.intro;
  const introType = intro && getType(tenant.slug, intro.type);
  // Auth's check of the editor, once: for the introduction's form and for noting the visit.
  const userRead = requireUserId(client);
  userRead.catch(() => undefined);
  const introRead =
    intro && introType ? userRead.then((userId) => introEditor({ tenant, type: introType, client, userId, intro, restored: query[RESTORED_PARAM], taken: query[TAKEN_PARAM] })) : null;
  introRead?.catch(() => undefined);
  const list = client
    .from('entry_list')
    .select('id, slug, first_published_at, archived_at, title, sort_at, status, updated_at, preview_detail')
    .eq('tenant_id', tenant.id)
    .eq('type', type.name);
  // A manually ordered type: by api.entry_list's order_position, then id, as api.move_entry and
  // the release build order it (migration 20261112230000_manual_order).
  const byHand = isManuallyOrdered(type);
  // A type ordered by a date shows that date, `sort_at`, under the date field's own label.
  const dateField = byHand ? null : ((type.fields as Record<string, { kind?: string; label?: string }>)[type.orderBy] ?? null);
  const dated = dateField !== null && (dateField.kind === 'date' || dateField.kind === 'datetime');
  const dateLabel = dated ? (dateField.label ?? type.orderBy) : null;
  // The type's contextual column (preview.detail), headed by its field's label.
  const detailKey = type.preview.detail;
  const detailLabel = detailKey ? ((type.fields as Record<string, { label?: string }>)[detailKey]?.label ?? detailKey) : null;
  // The columns a list can be put in order by, as they stand, with their names.
  const columns: [SortKey, string][] = [
    ['title', t.entries.title],
    ...(detailLabel ? ([['detail', detailLabel]] as [SortKey, string][]) : []),
    ...(dateLabel ? ([['date', dateLabel]] as [SortKey, string][]) : []),
    ['status', t.entries.status],
    ['updated', t.entries.updated],
  ];
  const state = parseEntryListState(query, { keys: columns.map(([key]) => key), manual: byHand });
  // Entries are moved only in the order they are moved in: under any other the list has no handle.
  const manual = byHand && state.sort === null;
  const narrowed = applyEntryListFilter(list, state);
  const ordered = orderEntryList(narrowed, state, byHand);
  // The status column says what the start page says (editor/overview.ts entryPill): an entry the
  // site has not confirmed is never shown as plainly live.
  // The site's address, for a row's "Afrita slóð" (RowActions): none when it cannot be read.
  const site = client.from('tenant_sites').select('base_url').eq('tenant_id', tenant.id).eq('active', true).order('base_url').limit(1);
  // Each status tab's count, under the same search: exact however many rows are shown, by the
  // list's own filter (entry-list-filter.ts), as head-only counts beside the other reads. Every
  // entry outside the trash has one of the four statuses, so "Allar" is their sum.
  const countOf = async (status: StatusFilter): Promise<number | null> => {
    const base = client.from('entry_list').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id).eq('type', type.name) as unknown as CountQuery;
    const { count, error: countError } = await applyEntryListFilter(base, { q: state.q, status });
    return countError || typeof count !== 'number' ? null : count;
  };
  // The type's list picture (preview.media): its file reference in each draft, by the field's
  // reference path (api.draft_asset_refs); the thumbnails themselves load in the browser. Read for
  // the whole type beside the other reads rather than for the rows shown after them; a type with
  // more than 1000 entries (PostgREST's max_rows) may show some rows without their picture.
  const mediaPath = previewMediaPath(type);
  const media = mediaPath
    ? client.from('draft_asset_refs').select('entry_id, asset_id').eq('tenant_id', tenant.id).eq('type', type.name).eq('path', mediaPath).limit(1000)
    : Promise.resolve({ data: [] as { entry_id: string; asset_id: string }[], error: null });
  // A move's new order is followed to the site (stage 6) where the releases are automatic and the module
  // declares a page that proves the type's order; the switch fails closed (off).
  const declaresOrder = manual && Object.hasOwn(manifest.site, type.name) && typeof manifest.site[type.name]?.ordered === 'function';
  // „Síðast yfirfarið“ under the heading, for a type the module says goes stale (decision 117).
  const months = manifest.review?.[type.name];
  const [{ data, error }, proof, { data: sites }, counted, { data: mediaRows }, autoReleases, userId, changes, reviews] = await Promise.all([
    ordered.range(0, state.page * LIST_PAGE_SIZE - 1),
    loadPublishProof(client, tenant.id),
    site,
    Promise.all(STATUS_FILTERS.map(countOf)),
    media,
    declaresOrder ? featureEnabled(client, 'shared_releases', tenant.id) : false,
    userRead,
    // What others changed since the reader's visit, for the dots: read before `<NoteVisit>` says they came.
    // Across the tenant, so as many as the API gives; a read that fails shows no dots.
    readChanges(client, tenant.id, 1000),
    months === undefined ? null : readReviews(client, tenant.id, { [type.name]: months }, new Date()),
  ]);
  if (error) throw new Error(`entry_list: ${error.code}`);
  const introduction = await introRead;
  const rows = (data ?? []) as Row[];
  const counts = new Map(STATUS_FILTERS.map((status, i) => [status, counted[i]] as const));
  const all = counted.every((n) => n !== null) ? counted.reduce<number>((sum, n) => sum + (n ?? 0), 0) : null;
  const shownTotal = state.status ? (counts.get(state.status) ?? null) : all;
  // More to show: the rows fill what was asked for and the count says there are others. Without a count
  // there may be.
  const more = rows.length >= state.page * LIST_PAGE_SIZE && (shownTotal === null || shownTotal > rows.length);
  const mediaOf = new Map(((mediaRows ?? []) as { entry_id: string; asset_id: string }[]).map((m) => [m.entry_id, m.asset_id]));
  const siteBase = usableSiteUrl(((sites ?? []) as { base_url: string }[])[0]?.base_url ?? '');
  const sitePath = manifest.site[type.name]?.path;
  const siteUrlOf = (row: Row) => entrySiteUrl(siteBase, sitePath, { ...row, type: type.name });
  const fieldLabels = Object.fromEntries(Object.entries(type.fields).map(([key, field]) => [key, (field as { label: string }).label]));
  const now = new Date();
  const base = `/t/${encodeURIComponent(tenant.slug)}/${encodeURIComponent(type.name)}`;
  const filtered = isFiltered(state);
  const dateOf = (row: Row): ListRow['date'] => {
    if (dateField === null || !dated || !row.sort_at) return null;
    const at = new Date(row.sort_at);
    return { iso: row.sort_at, text: dateField.kind === 'datetime' ? formatDateTime(at) : formatDate(at) };
  };
  const changed = new Map((changes.ok ? changes.value : []).map((change) => [change.entry_id, change]));
  // The names are looked up only where a row carries a dot, and stream in after it.
  const people = rows.some((row) => changed.has(row.id))
    ? tenantPeopleAsEditor(tenant.slug).then(
        (answer) => (answer.ok ? answer : { ok: false as const }),
        () => ({ ok: false as const }),
      )
    : null;
  const markOf = (id: string): ListRow['mark'] => {
    const change = changed.get(id);
    if (!change || !people) return undefined;
    const time = formatOverviewTime(change.saved_at, now);
    return (
      <Suspense fallback={<ChangedDot name={namedAs({ ok: false }, change.saved_by).name} time={time} />}>
        <ChangedMark peoplePromise={people} id={change.saved_by} time={time} />
      </Suspense>
    );
  };
  const review = reviews?.ok ? reviews.value[0] : undefined;
  const listRows: ListRow[] = rows.map((row) => ({
    mark: markOf(row.id),
    id: row.id,
    href: entryHref(tenant.slug, type.name, row),
    siteUrl: siteUrlOf(row),
    title: row.title,
    statusLabel: entryPill(row, proof).label,
    tone: entryPill(row, proof).tone,
    updatedAt: row.updated_at,
    updatedText: formatOverviewTime(row.updated_at, now),
    date: dateOf(row),
    media: mediaPath ? (mediaOf.get(row.id) ?? null) : undefined,
    detail: row.preview_detail ?? null,
    published: row.status === 'published' || row.status === 'changed',
  }));
  const views = entryViews(manifest, type.name);
  const create = <NewEntryButton tenantSlug={tenant.slug} type={type.name} label={item?.create} />;
  const inForce = sortInForce(state.sort, byHand);
  const headings: SortHeadings = Object.fromEntries(
    columns.map(([key]) => [key, { href: entryListHref(base, state, { sort: asChosen(nextSort(key, inForce), byHand) }), sorted: inForce?.key !== key ? null : inForce.dir === 'asc' ? 'ascending' : 'descending' }]),
  );
  const sorts = columns.flatMap(([key, name]) => bothSorts(key).map((sort) => ({ value: sortValue(sort), label: sortLabel(sort, name) })));
  const own = byHand ? { value: '', label: t.entries.sort.siteOrder } : sorts.find((choice) => choice.value === sortValue(sortInForce(null, false)))!;
  const statusTabs = [
    { value: '' as const, label: t.entries.filter.all, count: all },
    ...STATUS_FILTERS.map((status) => ({ value: status, label: FILTER_LABELS[status], count: counts.get(status) ?? null })),
  ].map(({ value, label, count }) => ({ label, count, href: entryListHref(base, state, { status: value === '' ? null : value }), current: value === (state.status ?? '') }));
  return (
    <>
      {bar}
      <main className="page">
        <NoteVisit tenantSlug={tenant.slug} userId={userId} />
        <SearchShortcut inputId="entry-search" />
        <ReturnMark />
        {placeTabs}
        <PageHeader
          title={heading}
          // An empty list has its one action in the empty state.
          actions={rows.length === 0 && !filtered ? null : create}
        >
          {shownTotal !== null && (rows.length > 0 || filtered) ? (
            <p className="lede" aria-live="polite">
              {entrySummary(rows.length, shownTotal, state.page * LIST_PAGE_SIZE)}
              {filtered ? null : <WaitingSummary changed={counts.get('changed') ?? 0} drafts={counts.get('draft') ?? 0} />}
            </p>
          ) : null}
          {review ? (
            <TypeReviewLine
              key={type.name}
              tenantSlug={tenant.slug}
              type={type.name}
              label={heading}
              text={(review.reviewed.by === 'confirmation' ? t.people.review.confirmed : t.people.review.changed).replace('{when}', dayDistance(review.reviewed.on, now))}
            />
          ) : reviews && !reviews.ok ? (
            <p className="type-review">
              {t.people.review.notRead}{' '}
              <a href={entryListHref(base, state, {})} className="btn btn-line btn-sm">
                {t.people.retry}
              </a>
            </p>
          ) : null}
        </PageHeader>
        {introduction}
        {rows.length === 0 && !filtered ? (
          <div className="card empty">
            <Cloud />
            {/* The module's own words for its empty list, where it has them (SI-07). */}
            <p>{item?.empty ?? t.entries.empty}</p>
            {create}
          </div>
        ) : (
          <EntryCollection
            rows={listRows}
            views={views}
            view={chosenView(views, (await cookies()).get(VIEW_COOKIE)?.value)}
            path={base}
            tenantSlug={tenant.slug}
            manual={manual}
            follow={autoReleases ? { tenantId: tenant.id, type: type.name } : null}
            filtered={filtered}
            fieldLabels={fieldLabels}
            detailLabel={detailLabel}
            dateLabel={dateLabel}
            headings={headings}
            ownOrderHref={byHand && !manual ? entryListHref(base, state, { sort: null }) : null}
            total={filtered ? null : shownTotal}
            icon={item?.icon ?? 'file'}
            toolbar={
              <>
                <StatusTabs label={t.entries.filter.status} tabs={statusTabs} />
                <div className="list-tools">
                  {/* A GET form that stays within the page (next/form), so an introduction being written above
                      keeps its text; without JavaScript it is a plain GET. The field starts anew with each
                      search, as it did when the page was loaded again: it shows what is in force, and a
                      phone's keyboard steps aside for the result. */}
                  <Form role="search" aria-label={t.entries.filter.label} action={base} prefetch={false} className="list-find">
                    <SearchField key={state.q} id="entry-search" name="q" label={t.entries.filter.search} placeholder={t.entries.filter.search} maxLength={MAX_QUERY_LENGTH} defaultValue={state.q} shortcut />
                    {state.status ? <input type="hidden" name="status" value={state.status} /> : null}
                    {/* Where the headings don't stand (a narrow list, cards; app/styles). Hidden, it still keeps
                        the order in force through a search. */}
                    <span className="list-sort">
                      <label htmlFor="entry-sort" className="sr-only">
                        {t.entries.sort.label}
                      </label>
                      <SubmitOnChange key={sortValue(state.sort)} id="entry-sort" name="sort" defaultValue={sortValue(state.sort) || own.value} options={[own, ...sorts.filter((choice) => choice !== own)]} />
                    </span>
                  </Form>
                  {filtered ? (
                    <Link href={entryListHref(base, state, { q: '', status: null })} className="list-clear">
                      {t.entries.filter.clear}
                    </Link>
                  ) : null}
                </div>
              </>
            }
            empty={
              <div className="card empty">
                <p>{t.entries.filter.none}</p>
              </div>
            }
          />
        )}
        {more && rows.length > 0 ? (
          state.page < MAX_LIST_PAGE ? (
            <Link href={entryListHref(base, state, { page: state.page + 1 })} className="btn btn-line list-more" scroll={false} prefetch={false}>
              {t.library.more}
            </Link>
          ) : (
            <Notice tone="info">{t.entries.capped.replace('{n}', String(MAX_LIST_PAGE * LIST_PAGE_SIZE))}</Notice>
          )
        ) : null}
      </main>
    </>
  );
}
