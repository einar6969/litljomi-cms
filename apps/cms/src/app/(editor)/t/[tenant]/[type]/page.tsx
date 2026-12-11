import { isManuallyOrdered, isSingleton } from '@litljomi/cms-schema';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NewEntryButton } from '@/editor/NewEntryButton';
import { OpenSingleton } from '@/editor/OpenSingleton';
import { entryHref, entryRowId, entrySiteUrl } from '@/editor/entry-url';
import { OrderedEntryTable, type OrderedRow } from '@/editor/OrderedEntryTable';
import { ReturnMark } from '@/editor/ReturnMark';
import { RESTORED_PARAM } from '@/editor/revisions';
import { RowActions } from '@/editor/RowActions';
import { entryPill, formatOverviewTime, usableSiteUrl } from '@/editor/overview';
import { entryEditor, loadEntry } from '@/editor/server/entry-page';
import { loadPublishProof } from '@/editor/server/tenant-overview';
import { tenantMetadata } from '@/editor/page-title';
import { SearchShortcut } from '@/editor/SearchShortcut';
import { StatusFilterControl } from '@/editor/StatusFilterControl';
import { structureLabel } from '@/editor/structure';
import { applyEntryListFilter, isFiltered, MAX_QUERY_LENGTH, parseEntryListFilter, STATUS_FILTERS, type StatusFilter } from '@/editor/entry-list-filter';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { StatusBadge } from '@/ui/StatusBadge';
import { TopBar } from '@/ui/TopBar';
import { Cloud } from '@/ui/Wordmark';
import { requireUserId } from '@/lib/auth/session';
import { createEditorClient } from '@/lib/supabase/server';
import type { SupabaseClient } from '@/lib/supabase/types';
import { currentTenant, isActive } from '@/lib/tenant';
import { getModule, getType } from '@/modules/registry';
import { LinkPending } from '@/ui/LinkPending';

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
  status: keyof typeof t.entries.statuses;
  updated_at: string;
};

const MAX_ROWS = 200;


const FILTER_LABELS: Record<StatusFilter, string> = { ...t.entries.statuses, unpublished: t.entries.filter.unpublished };


/** The type's name in the editor: its label in the module's navigation, else the type's own. */
const typeHeading = (tenantSlug: string, typeName: string): string | null => {
  const type = getType(tenantSlug, typeName);
  return type ? (structureLabel(getModule(tenantSlug)!.structure, type.name) ?? type.label) : null;
};

/**
 * The id of a singleton type's one live entry, or null when it has none yet. `api.entry_list` under
 * the editor's session, so RLS decides what is found; live is "not in the trash", as
 * `api.create_singleton_entry` reads it (tenant, type, `archived_at is null`). The view does not
 * carry `cms.entries.singleton`, so that part of the function's condition is read from the count:
 * the database lets a type's live entries be one singleton entry or any number of ordinary ones,
 * never both (private.entries_check_singleton), so more than one live entry means none is the
 * singleton. Then the page hands over to the action, which answers as it always has. What the
 * count cannot tell: a type with exactly one live entry that is not marked a singleton (a type
 * made a singleton in its module after one ordinary entry was written). That entry is shown as the
 * type's page, where the action refuses it (`singleton_mismatch`). A database error is thrown with
 * its code only.
 */
async function liveSingletonId(client: SupabaseClient, tenantId: string, type: string): Promise<string | null> {
  const { data, error } = await client.from('entry_list').select('id').eq('tenant_id', tenantId).eq('type', type).is('archived_at', null).limit(2);
  if (error) throw new Error(`entry_list: ${error.code}`);
  const live = (data ?? []) as { id: string }[];
  return live.length === 1 ? live[0]!.id : null;
}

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
  const bar = <TopBar title={tenant.name} crumbs={[{ label: tenant.name, href: tenantPath }, { label: heading }]} />;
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
      // Gone, or in the trash, between the two reads: as when there is none.
      if (loaded && loaded.entry.status !== 'archived') {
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
  const list = client
    .from('entry_list')
    .select('id, slug, first_published_at, archived_at, title, sort_at, status, updated_at')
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
  const [{ data, error }, proof, { data: sites }] = await Promise.all([ordered.limit(MAX_ROWS), loadPublishProof(client, tenant.id), site]);
  if (error) throw new Error(`entry_list: ${error.code}`);
  const rows = (data ?? []) as Row[];
  const siteBase = usableSiteUrl(((sites ?? []) as { base_url: string }[])[0]?.base_url ?? '');
  const sitePath = manifest.site[type.name]?.path;
  const siteUrlOf = (row: Row) => entrySiteUrl(siteBase, sitePath, { ...row, type: type.name });
  const fieldLabels = Object.fromEntries(Object.entries(type.fields).map(([key, field]) => [key, (field as { label: string }).label]));
  const now = new Date();
  const base = `/t/${encodeURIComponent(tenant.slug)}/${encodeURIComponent(type.name)}`;
  const filtered = isFiltered(filter);
  // Entries in the trash are never listed here (H2), so every listed row of a manual type moves.
  const movable = manual;
  const orderedRows: OrderedRow[] = !movable ? [] : rows.map((row) => ({
    id: row.id,
    href: entryHref(tenant.slug, type.name, row),
    siteUrl: siteUrlOf(row),
    title: row.title,
    statusLabel: entryPill(row, proof).label,
    tone: entryPill(row, proof).tone,
    updatedAt: row.updated_at,
    updatedText: formatOverviewTime(row.updated_at, now),
  }));
  return (
    <>
      {bar}
      <main className="page">
        <SearchShortcut inputId="entry-search" />
        <ReturnMark />
        <div className="head">
          <h1>{heading}</h1>
          {/* An empty list has its one action in the empty state. */}
          {rows.length === 0 && !filtered ? null : <NewEntryButton tenantSlug={tenant.slug} type={type.name} />}
        </div>
        {rows.length === 0 && !filtered ? null : (
          <form role="search" aria-label={t.entries.filter.label} method="get" action={base} className="tools">
            <div className="search">
              <label htmlFor="entry-search" className="sr-only">
                {t.entries.filter.search}
              </label>
              <Icon name="search" />
              <input id="entry-search" name="q" type="search" placeholder={t.entries.filter.search} maxLength={MAX_QUERY_LENGTH} defaultValue={filter.q} />
              <span className="kbd" aria-hidden="true">
                /
              </span>
            </div>
            <StatusFilterControl
              legend={t.entries.filter.status}
              options={[{ value: '', label: t.entries.filter.all }, ...STATUS_FILTERS.map((status) => ({ value: status, label: FILTER_LABELS[status] }))]}
              current={filter.status ?? ''}
            />
            <Button type="submit">{t.entries.filter.submit}</Button>
            {filtered ? (
              <Link href={base} className="inline-flex min-h-[44px] items-center px-2 text-sm">
                {t.entries.filter.clear}
              </Link>
            ) : null}
          </form>
        )}
        {rows.length === 0 ? (
          <div className="card empty">
            {filtered ? null : <Cloud />}
            <p>{filtered ? t.entries.filter.none : t.entries.empty}</p>
            {filtered ? null : <NewEntryButton tenantSlug={tenant.slug} type={type.name} />}
          </div>
        ) : movable ? (
          <OrderedEntryTable rows={orderedRows} filtered={filtered} fieldLabels={fieldLabels} />
        ) : (
          <div className="card tbl-w">
            {/* Below 768 px the table is restyled as stacked rows (globals.css). Some screen readers
                drop a table's semantics once it is no longer display:table, so the roles are stated. */}
            <table role="table" className="tbl entry-table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{t.entries.title}</th>
                  <th role="columnheader" className="w-status">
                    {t.entries.status}
                  </th>
                  <th role="columnheader" className="w-time">
                    {t.entries.updated}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {rows.map((row) => (
                  <tr key={row.id} id={entryRowId(row.id)} role="row">
                    <td role="cell">
                      <div className="row-title">
                        <Link id={`${entryRowId(row.id)}-t`} href={entryHref(tenant.slug, type.name, row)} prefetch={false} className={row.title ? 't' : 't text-muted'}>
                          {row.title ?? t.entries.untitled}
                          <LinkPending />
                        </Link>
                        <RowActions entryId={row.id} titleId={`${entryRowId(row.id)}-t`} siteUrl={siteUrlOf(row)} fieldLabels={fieldLabels} />
                      </div>
                    </td>
                    <td role="cell">
                      <StatusBadge tone={entryPill(row, proof).tone}>{entryPill(row, proof).label}</StatusBadge>
                    </td>
                    <td role="cell">
                      <time className="mono text-muted" dateTime={row.updated_at}>
                        {formatOverviewTime(row.updated_at, now)}
                      </time>
                    </td>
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
