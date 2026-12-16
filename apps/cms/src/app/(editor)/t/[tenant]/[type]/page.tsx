import { isManuallyOrdered, isSingleton, listWorkspaceOf, previewMediaPath, structureItems } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NewEntryButton } from '@/editor/NewEntryButton';
import { OpenSingleton } from '@/editor/OpenSingleton';
import { entryHref, entryRowId, entrySiteUrl } from '@/editor/entry-url';
import { EntryCells, entrySummary, type ListRow } from '@/editor/EntryCells';
import { OrderedEntryTable } from '@/editor/OrderedEntryTable';
import { ReturnMark } from '@/editor/ReturnMark';
import { RESTORED_PARAM } from '@/editor/revisions';
import { entryPill, formatOverviewTime, usableSiteUrl } from '@/editor/overview';
import { ListWorkspaceTabs } from '@/editor/ListWorkspaceTabs';
import { entryEditor, introEditor, liveSingletonId, loadEntry } from '@/editor/server/entry-page';
import { loadPublishProof } from '@/editor/server/tenant-overview';
import { tenantMetadata } from '@/editor/page-title';
import { SearchShortcut } from '@/editor/SearchShortcut';
import { StatusTabs } from '@/editor/StatusTabs';
import { structureLabel } from '@/editor/structure';
import { applyEntryListFilter, isFiltered, MAX_QUERY_LENGTH, parseEntryListFilter, STATUS_FILTERS, statusTabHref, type FilterableQuery, type StatusFilter } from '@/editor/entry-list-filter';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { TopBar } from '@/ui/TopBar';
import { Cloud } from '@/ui/Wordmark';
import { requireUserId } from '@/lib/auth/session';
import { formatDate, formatDateTime } from '@/lib/icelandic-date';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';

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

const MAX_ROWS = 200;

/** A head-only count of api.entry_list that the list's filter can narrow (entry-list-filter.ts). */
type CountQuery = FilterableQuery<CountQuery> & PromiseLike<{ count: number | null; error: unknown }>;


const FILTER_LABELS: Record<StatusFilter, string> = { ...t.entries.statuses, unpublished: t.entries.filter.unpublished };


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
// in the order the site shows, which the editor changes here. The tenant is resolved through
// api.my_tenants and the type must be in its module; the rows come from api.entry_list under the
// editor's session, so RLS decides what is listed. The title search and status filter (M2-10) are
// in the URL, sent by a plain GET form, so they work before the page's JavaScript has loaded. A
// singleton type has no list: its page is the type's one entry, shown here at the type's address
// (the same editor as at the entry's own address, editor/server/entry-page.tsx). The entry is
// looked up with a plain select, so rendering or prefetching this page creates nothing; only when
// there is none yet does the page hand over to OpenSingleton, whose action creates it (§10.1).
export default async function EntryListPage({ params, searchParams }: Props) {
  const { tenant: slug, type: typeName } = await params;
  const query = await searchParams;
  const filter = parseEntryListFilter(query);
  const tenant = await currentTenant(slug);
  if (!tenant) notFound();
  if (!isActive(tenant)) return null;
  const type = getType(tenant.slug, typeName);
  if (!type) notFound();
  const manifest = getModule(tenant.slug)!;
  const heading = typeHeading(tenant.slug, type.name)!;
  const tenantPath = `/t/${encodeURIComponent(tenant.slug)}`;
  const place = listWorkspaceOf(manifest, type.name);
  const bar = (
    <>
      <TopBar title={tenant.name} crumbs={[{ label: tenant.name, href: tenantPath }, { label: place?.workspace ?? heading }]} />
      {place ? <ListWorkspaceTabs label={place.workspace} tabs={place.items.map((item) => ({ label: item.label, href: `${tenantPath}/${encodeURIComponent(item.type)}`, current: item.type === type.name }))} /> : null}
    </>
  );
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
        return entryEditor({ tenant, type, client, userId, loaded, restored: query[RESTORED_PARAM] === '1' });
      }
    }
    return (
      <>
        {bar}
        <main className="page">
          <h1>{heading}</h1>
          <OpenSingleton tenantSlug={tenant.slug} type={type.name} />
        </main>
      </>
    );
  }
  const client = await createEditorClient();
  // The single page that introduces this list on the site, edited here above its rows.
  const intro = structureItems(manifest).find((item) => item.type === type.name)?.intro;
  const introType = intro && getType(tenant.slug, intro.type);
  const introRead =
    intro && introType ? requireUserId(client).then((userId) => introEditor({ tenant, type: introType, client, userId, intro, restored: query[RESTORED_PARAM] === '1' })) : null;
  introRead?.catch(() => undefined);
  const list = client
    .from('entry_list')
    .select('id, slug, first_published_at, archived_at, title, sort_at, status, updated_at, preview_detail')
    .eq('tenant_id', tenant.id)
    .eq('type', type.name);
  // A manually ordered type: by api.entry_list's order_position, then id, as api.move_entry and
  // the release build order it (migration 20261112230000_manual_order).
  const manual = isManuallyOrdered(type);
  const narrowed = applyEntryListFilter(list, filter);
  const ordered = manual ? narrowed.order('order_position', { ascending: true }).order('id', { ascending: true }) : narrowed.order('updated_at', { ascending: false });
  // The status column says what the start page says (editor/overview.ts entryPill): an entry the
  // site has not confirmed is never shown as plainly live.
  // The site's address, for a row's "Afrita slóð" (RowActions): none when it cannot be read.
  const site = client.from('tenant_sites').select('base_url').eq('tenant_id', tenant.id).eq('active', true).order('base_url').limit(1);
  // Each status tab's count, under the same search: exact whatever the list's MAX_ROWS, by the
  // list's own filter (entry-list-filter.ts), as head-only counts beside the other reads. Every
  // entry outside the trash has one of the four statuses, so "Allar" is their sum.
  const countOf = async (status: StatusFilter): Promise<number | null> => {
    const base = client.from('entry_list').select('id', { count: 'exact', head: true }).eq('tenant_id', tenant.id).eq('type', type.name) as unknown as CountQuery;
    const { count, error: countError } = await applyEntryListFilter(base, { q: filter.q, status });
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
  const [{ data, error }, proof, { data: sites }, counted, { data: mediaRows }] = await Promise.all([
    ordered.limit(MAX_ROWS),
    loadPublishProof(client, tenant.id),
    site,
    Promise.all(STATUS_FILTERS.map(countOf)),
    media,
  ]);
  if (error) throw new Error(`entry_list: ${error.code}`);
  const introduction = await introRead;
  const rows = (data ?? []) as Row[];
  const counts = new Map(STATUS_FILTERS.map((status, i) => [status, counted[i]] as const));
  const all = counted.every((n) => n !== null) ? counted.reduce<number>((sum, n) => sum + (n ?? 0), 0) : null;
  const shownTotal = filter.status ? (counts.get(filter.status) ?? null) : all;
  const mediaOf = new Map(((mediaRows ?? []) as { entry_id: string; asset_id: string }[]).map((m) => [m.entry_id, m.asset_id]));
  const siteBase = usableSiteUrl(((sites ?? []) as { base_url: string }[])[0]?.base_url ?? '');
  const sitePath = manifest.site[type.name]?.path;
  const siteUrlOf = (row: Row) => entrySiteUrl(siteBase, sitePath, { ...row, type: type.name });
  const fieldLabels = Object.fromEntries(Object.entries(type.fields).map(([key, field]) => [key, (field as { label: string }).label]));
  const now = new Date();
  const base = `/t/${encodeURIComponent(tenant.slug)}/${encodeURIComponent(type.name)}`;
  const filtered = isFiltered(filter);
  // A type ordered by a date shows that date, `sort_at`, under the date field's own label.
  const dateField = manual ? null : ((type.fields as Record<string, { kind?: string; label?: string }>)[type.orderBy] ?? null);
  const dated = dateField !== null && (dateField.kind === 'date' || dateField.kind === 'datetime');
  const dateOf = (row: Row): ListRow['date'] => {
    if (!dated || !row.sort_at) return null;
    const at = new Date(row.sort_at);
    return { iso: row.sort_at, text: dateField.kind === 'datetime' ? formatDateTime(at) : formatDate(at) };
  };
  const listRows: ListRow[] = rows.map((row) => ({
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
  }));
  // The type's contextual column (preview.detail), headed by its field's label.
  const detailKey = type.preview.detail;
  const detailLabel = detailKey ? ((type.fields as Record<string, { label?: string }>)[detailKey]?.label ?? detailKey) : null;
  const current = filter.status ?? '';
  const statusTabs = [
    { value: '', label: t.entries.filter.all, count: all },
    ...STATUS_FILTERS.map((status) => ({ value: status, label: FILTER_LABELS[status], count: counts.get(status) ?? null })),
  ].map(({ value, label, count }) => ({ label, count, href: statusTabHref(base, filter.q, value), current: value === current }));
  return (
    <>
      {bar}
      <main className="page">
        <SearchShortcut inputId="entry-search" />
        <ReturnMark />
        <div className="head">
          <div className="head-t">
            <h1>{heading}</h1>
            {shownTotal !== null && (rows.length > 0 || filtered) ? <p className="lede" aria-live="polite">{entrySummary(rows.length, shownTotal, MAX_ROWS)}</p> : null}
          </div>
          {/* An empty list has its one action in the empty state. */}
          {rows.length === 0 && !filtered ? null : <NewEntryButton tenantSlug={tenant.slug} type={type.name} />}
        </div>
        {introduction}
        {rows.length === 0 && !filtered ? null : (
          <div className="list-bar">
            <StatusTabs label={t.entries.filter.status} tabs={statusTabs} />
            {/* A GET form that stays within the page (next/form), so an introduction being written above
                keeps its text; without JavaScript it is a plain GET. The field starts anew with each
                search, as it did when the page was loaded again: it shows what is in force, and a
                phone's keyboard steps aside for the result. */}
            <Form role="search" aria-label={t.entries.filter.label} action={base} prefetch={false} className="search list-search">
              <label htmlFor="entry-search" className="sr-only">
                {t.entries.filter.search}
              </label>
              <Icon name="search" />
              <input key={filter.q} id="entry-search" name="q" type="search" enterKeyHint="search" placeholder={t.entries.filter.search} maxLength={MAX_QUERY_LENGTH} defaultValue={filter.q} />
              {filter.status ? <input type="hidden" name="status" value={filter.status} /> : null}
              <span className="kbd" aria-hidden="true">
                /
              </span>
            </Form>
            {filtered ? (
              <Link href={base} className="list-clear">
                {t.entries.filter.clear}
              </Link>
            ) : null}
          </div>
        )}
        {rows.length === 0 ? (
          <div className="card empty">
            {filtered ? null : <Cloud />}
            <p>{filtered ? t.entries.filter.none : t.entries.empty}</p>
            {filtered ? null : <NewEntryButton tenantSlug={tenant.slug} type={type.name} />}
          </div>
        ) : manual ? (
          <OrderedEntryTable rows={listRows} filtered={filtered} fieldLabels={fieldLabels} tenantSlug={tenant.slug} detailLabel={detailLabel} />
        ) : (
          <div className="card tbl-w">
            {/* Below 768 px the table is restyled as stacked rows (app/styles). Some screen readers
                drop a table's semantics once it is no longer display:table, so the roles are stated. */}
            <table role="table" className="tbl entry-table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{t.entries.title}</th>
                  {detailLabel ? (
                    <th role="columnheader" className="w-detail">
                      {detailLabel}
                    </th>
                  ) : null}
                  {dated ? (
                    <th role="columnheader" className="w-date">
                      {dateField.label ?? type.orderBy}
                    </th>
                  ) : null}
                  <th role="columnheader" className="w-status">
                    {t.entries.status}
                  </th>
                  <th role="columnheader" className="w-time">
                    {t.entries.updated}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {listRows.map((row) => (
                  <tr key={row.id} id={entryRowId(row.id)} role="row">
                    <EntryCells row={row} withDate={dated} withDetail={detailLabel !== null} fieldLabels={fieldLabels} tenantSlug={tenant.slug} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  );
}
