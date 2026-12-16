import type { StructureNode } from '@litljomi/cms-schema';
import Link from 'next/link';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import { EntryThumb } from './EntryThumb';
import { altMissingLine, compactPillLabel, entryPill, formatOverviewTime, overviewTypes, type OverviewEntry, type Read, type StatusSummary } from './overview';
import type { TenantOverviewData } from './server/tenant-overview';
import { editingHref } from './structure';
import { StructureNav } from './StructureNav';
import { LinkPending } from '@/ui/LinkPending';

type Props = {
  tenantSlug: string;
  tenantName: string;
  /** The signed-in account's given name (`givenNameOf` its full name), greeted by name; null without one. */
  givenName?: string | null;
  structure: StructureNode[];
  /** What to call a content type, resolved by the page. Without a label a row shows none, never the key. */
  typeLabel: (type: string) => string | undefined;
  overview: TenantOverviewData;
  /** The moment "í dag" and "í gær" are counted from. */
  now: Date;
  /** How many images have no alt text (the library's own filter), or null when it could not be read. */
  missingAlt: number | null;
};

const Pill = ({ entry, status }: { entry: Pick<OverviewEntry, 'id' | 'status'>; status: Read<StatusSummary> }) => {
  const { label, tone } = entryPill(entry, status);
  const short = compactPillLabel(label);
  return (
    <StatusBadge tone={tone} title={short === label ? undefined : label}>
      {short}
    </StatusBadge>
  );
};

function Time({ iso, now, className = '' }: { iso: string; now: Date; className?: string }) {
  return (
    <time dateTime={iso} className={`num ${className}`.trim()}>
      {formatOverviewTime(iso, now)}
    </time>
  );
}

function RecentTable({ rows, tenantSlug, structure, typeLabel, status, now }: { rows: OverviewEntry[]; tenantSlug: string; structure: StructureNode[]; typeLabel: Props['typeLabel']; status: Read<StatusSummary>; now: Date }) {
  const singletons = new Set(overviewTypes(structure).singletons.map((item) => item.type));
  return (
    // Below 768 px the table is stacked (app/styles), so its roles are stated, as in the entry list.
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
        {rows.map((row) => {
          const label = typeLabel(row.type);
          // A singleton with no stored title is named by its type; the small label then would repeat it.
          const named = !row.title && singletons.has(row.type) && label ? label : null;
          return (
            <tr key={row.id} role="row">
              <td role="cell">
                <Link href={editingHref(structure, tenantSlug, row.type, row)} prefetch={false} className={row.title || named ? 't' : 't text-muted'}>
                  {row.title || named || t.entries.untitled}
                  <LinkPending />
                </Link>
                {label && !named ? <span className="ov-type">{label}</span> : null}
              </td>
              <td role="cell">
                <Pill entry={row} status={status} />
              </td>
              <td role="cell">
                <Time iso={row.updated_at} now={now} className="text-muted" />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The site's address as the link shows it: its host and path, without the scheme or a last slash. */
const siteLabel = (url: string): string => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** One waiting entry: its picture, its title, type and time, and its pill. */
function WaitingRow({ row, href, tenantSlug, label, singleton, thumb, status, now }: { row: OverviewEntry; href: string; tenantSlug: string; label: string | undefined; singleton: boolean; thumb: string | null | undefined; status: Read<StatusSummary>; now: Date }) {
  // A singleton with no stored title is named by its type, as in the recent table.
  const named = !row.title && singleton && label ? label : null;
  return (
    <li className="wait-row">
      {thumb !== undefined ? <EntryThumb tenantSlug={tenantSlug} assetId={thumb} /> : null}
      <span className="wait-main">
        <Link href={href} prefetch={false} className={row.title || named ? 't' : 't text-muted'}>
          {row.title || named || t.entries.untitled}
          <LinkPending />
        </Link>
        <span className="wait-meta">
          {label ? <>{label} · </> : null}
          <Time iso={row.updated_at} now={now} />
        </span>
      </span>
      <Pill entry={row} status={status} />
    </li>
  );
}

/** „Góðan daginn, Dagný.“ for an account with a name, else „Góðan daginn.“ */
export function greeting(givenName: string | null | undefined): string {
  return givenName ? t.tenant.greetingNamed.replace('{name}', () => givenName) : t.tenant.greeting;
}

/**
 * The tenant home, D1 (Phase C): the greeting under the tenant's name and the site's address; then
 * what waits, listed under the band's own sentence, and the recent changes; beside them the content
 * types, the pages and, when images lack alt text, a nudge to the library. What it says comes from
 * `loadTenantOverview` and editor/overview.ts; this file only lays it out.
 */
export function TenantOverview({ tenantSlug, tenantName, givenName, structure, typeLabel, overview, now, missingAlt }: Props) {
  const { band, counts, recent, waiting, waitingTotal, showingWaiting, thumbs, pages, pagesFailed, status } = overview;
  const base = `/t/${encodeURIComponent(tenantSlug)}`;
  const listed = waiting.ok ? waiting.value : [];
  const singletons = new Set(overviewTypes(structure).singletons.map((item) => item.type));
  return (
    <>
      <div className="head dash-head">
        <div className="hello">
          <h1 className="kicker">{tenantName}</h1>
          <p className="greet">{greeting(givenName)}</p>
        </div>
        {band.siteUrl ? (
          <p className="dash-site">
            {band.tag ? <span className="sr-only">{t.overview.live}</span> : null}
            <a href={band.siteUrl} target="_blank" rel="noopener noreferrer" className="btn btn-line site-link">
              <span className={band.tag ? 'dot dot-live' : 'dot'} aria-hidden="true" />
              <span className="sr-only">{t.overview.viewSite}: </span>
              <span className="site-host">{siteLabel(band.siteUrl)}</span>
              <Icon name="arrowUpRight" />
            </a>
          </p>
        ) : null}
      </div>

      <div className="dash">
        <div className="dash-main">
          <section className="dash-sec" aria-labelledby="site-state">
            <div className="dash-wait-h">
              <h2 id="site-state">{band.heading}</h2>
              {band.tag && !band.siteUrl ? <span className="tag-go">{t.overview.live}</span> : null}
              {band.lastPublished ? (
                <p className="text-sm text-muted">
                  <span>{t.overview.lastPublished}</span> <Time iso={band.lastPublished} now={now} />
                </p>
              ) : null}
            </div>
            {!waiting.ok ? (
              <Notice tone="error">{t.editor.reference.loadError}</Notice>
            ) : listed.length > 0 ? (
              <ul className="wait-list" data-testid="waiting">
                {listed.map((row) => (
                  <WaitingRow key={row.id} row={row} href={editingHref(structure, tenantSlug, row.type, row)} tenantSlug={tenantSlug} label={typeLabel(row.type)} singleton={singletons.has(row.type)} thumb={thumbs.get(row.id)} status={status} now={now} />
                ))}
              </ul>
            ) : null}
            {showingWaiting ? (
              <Link href={base} className="dash-more">
                {t.entries.filter.clear}
              </Link>
            ) : waitingTotal > listed.length ? (
              <Link href={`${base}?breytingar=1#site-state`} className="dash-more">
                {t.overview.showAll}
              </Link>
            ) : null}
          </section>

          <section className="dash-sec" aria-labelledby="recent">
            <h2 className="dash-h" id="recent">
              {t.overview.recent}
            </h2>
            {!recent.ok ? (
              <Notice tone="error">{t.editor.reference.loadError}</Notice>
            ) : recent.value.length === 0 ? (
              <p className="text-sm text-muted">{t.entries.empty}</p>
            ) : (
              <RecentTable rows={recent.value} tenantSlug={tenantSlug} structure={structure} typeLabel={typeLabel} status={status} now={now} />
            )}
          </section>
        </div>

        <aside className="dash-side">
          <StructureNav tenantSlug={tenantSlug} structure={structure} counts={counts} />
          {pages.length > 0 ? (
            <section aria-labelledby="pages-h">
              <h2 className="side-h" id="pages-h">
                {t.overview.pages}
              </h2>
              {pagesFailed ? <Notice tone="error">{t.editor.reference.loadError}</Notice> : null}
              <ul className="side-list">
                {pages.map(({ type, label, entry }) => (
                  <li key={type} className="side-row pg-row">
                    <Link href={editingHref(structure, tenantSlug, type, null)} prefetch={false} className="side-t">
                      {label}
                      <LinkPending />
                    </Link>
                    {entry ? <Pill entry={entry} status={status} /> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {missingAlt !== null && missingAlt > 0 ? (
            <section className="nudge" aria-labelledby="alt-h">
              <h2 className="side-h" id="alt-h">
                {t.library.title}
              </h2>
              <p className="text-sm text-muted">{altMissingLine(missingAlt)}</p>
              <Link href={`${base}/assets?filter=missing-alt`} className="nudge-link">
                {missingAlt === 1 ? t.overview.altLinkOne : t.overview.altLinkMany}
              </Link>
            </section>
          ) : null}
        </aside>
      </div>
    </>
  );
}
