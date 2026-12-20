import type { StructureNode } from '@litljomi/cms-schema';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EntryThumb } from '@/editor/EntryThumb';
import { altMissingLine, compactPillLabel, entryPill, formatOverviewTime, isSingular, siteLabel, TRASH_WARNING_DAYS, type OverviewEntry } from '@/editor/overview';
import type { TenantOverviewData } from '@/editor/server/tenant-overview';
import { editingHref, type NewEntryType } from '@/editor/structure';
import { t } from '@/i18n/is';
import { reykjavikParts } from '@/lib/icelandic-date';
import { HelpDialog } from '@/ui/HelpDialog';
import { Icon } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { Notice } from '@/ui/Notice';
import { NewEntryMenu } from './NewEntryMenu';
import { PendingActions } from './PendingActions';


/**
 * The greeting for an account with a name, by the clock in Reykjavík: „Góðan daginn, Anna.“ from 05:00,
 * „Gott kvöld, Anna.“ from 18:00 and „Gaman að sjá þig, Anna.“ from midnight. An account without a name
 * gets „Góðan daginn.“ at any hour.
 */
export function greeting(givenName: string | null | undefined, now: Date): string {
  if (!givenName) return t.tenant.greeting;
  const { hour } = reykjavikParts(now)!;
  const { day, evening, night } = t.tenant.greetingNamed;
  return (hour < 5 ? night : hour < 18 ? day : evening).replace('{name}', () => givenName);
}

/**
 * How many entries the trash deletes for good within `TRASH_WARNING_DAYS`, and when: one entry by its
 * own day („1 færsla eyðist varanlega eftir 4 daga“); several by the window and the first of them
 * („3 færslur eyðast varanlega á næstu 7 dögum, sú fyrsta eftir 2 daga“), since only the soonest day
 * is read and the others may differ.
 */
export function trashLine(count: number, soonest: string, now: Date): string {
  const days = Math.max(0, Math.ceil((Date.parse(soonest) - now.getTime()) / 86_400_000));
  const when = days === 0 ? t.home.today : (isSingular(days) ? t.home.inDaysOne : t.home.inDaysMany).replace('{d}', String(days));
  const line = count === 1 ? t.home.trashSoonOne : isSingular(count) ? t.home.trashSoonSeveralOne : t.home.trashSoonSeveralMany;
  return line.replace('{n}', String(count)).replace('{days}', String(TRASH_WARNING_DAYS)).replace('{when}', when);
}

type Props = {
  tenantSlug: string;
  tenantId: string;
  tenantName: string;
  givenName: string | null;
  structure: StructureNode[];
  typeLabel: (type: string) => string | undefined;
  /** The module's list types, for „Ný færsla“. */
  newTypes: readonly NewEntryType[];
  overview: TenantOverviewData;
  missingAlt: number | null;
  now: Date;
  /** The streamed parts, each in its own boundary: the figures, the timeline, the editors. */
  analytics: ReactNode | null;
  activity: ReactNode;
  editors: ReactNode;
};

function WorkRow({ row, tenantSlug, tenantId, structure, typeLabel, thumbs, overview, now, draft }: { row: OverviewEntry; tenantSlug: string; tenantId: string; structure: StructureNode[]; typeLabel: Props['typeLabel']; thumbs: ReadonlyMap<string, string | null>; overview: TenantOverviewData; now: Date; draft: boolean }) {
  const href = editingHref(structure, tenantSlug, row.type, row);
  const thumb = thumbs.get(row.id);
  const label = typeLabel(row.type);
  const pill = entryPill(row, overview.status);
  const tag = draft ? t.entries.statuses.draft : compactPillLabel(pill.label);
  // A request gone wrong or on its way says so in its own words; a plain change can be published here.
  const canPublish = !draft && row.status === 'changed' && typeof row.draft_version === 'number' && !(overview.status.ok && overview.status.value.unproven.has(row.id));
  return (
    <li className="home-work-row">
      {thumb !== undefined ? <EntryThumb tenantSlug={tenantSlug} assetId={thumb} /> : <span className="row-thumb home-thumb-none" aria-hidden="true" />}
      <span className="home-work-main">
        <Link href={href} prefetch={false} className="home-work-title">
          {row.title || t.entries.untitled}
          <LinkPending />
        </Link>
        <span className="home-work-meta">
          <span className={`home-tag home-tag-${draft ? 'draft' : pill.tone}`}>{tag}</span>
          {label ? ` · ${label}` : ''}
          {draft ? ` · ${t.home.neverPublished}` : ''} · <time dateTime={row.updated_at}>{formatOverviewTime(row.updated_at, now)}</time>
        </span>
      </span>
      {canPublish ? (
        <PendingActions tenantId={tenantId} entryId={row.id} href={href} version={row.draft_version!} publishedVersion={row.published_draft_version ?? null} />
      ) : (
        <span className="home-acts">
          <Link href={href} className="btn btn-line btn-sm" prefetch={false}>
            {draft ? t.home.continue : t.home.open}
          </Link>
        </span>
      )}
    </li>
  );
}

/**
 * The start page of I.2 (Einar, 2026-12-18): the greeting and the site's state in one sentence, „Ný
 * færsla“; then what waits for the editor, when anything does; then the figures and the most visited
 * pages (where the module has analytics), the timeline, the editors (where more than one edits), and
 * what needs a look. The parts that wait on others (Umami, the names) stream in their own boundaries.
 */
export function HomeView({ tenantSlug, tenantId, tenantName, givenName, structure, typeLabel, newTypes, overview, missingAlt, now, analytics, activity, editors }: Props) {
  const { band, waiting, waitingTotal, showingWaiting, drafts, thumbs, trashSoon } = overview;
  const base = `/t/${encodeURIComponent(tenantSlug)}`;
  const waitingRows = waiting.ok ? waiting.value : [];
  const draftRows = drafts.ok ? drafts.value : [];
  const hasWork = waitingRows.length > 0 || draftRows.length > 0 || !waiting.ok;
  const waits = waitingTotal > 0;
  const trash = trashSoon.count > 0 && trashSoon.soonest ? trashLine(trashSoon.count, trashSoon.soonest, now) : null;
  const alt = missingAlt !== null && missingAlt > 0 ? altMissingLine(missingAlt).replace(/\.$/, '') : null;
  const reminders = (
    <>
      {trash ? (
        <Link href={`${base}/trash`} className="home-note" prefetch={false}>
          <Icon name="trash" />
          <span>{trash}</span>
        </Link>
      ) : null}
      {alt ? (
        <Link href={`${base}/assets?filter=missing-alt`} className="home-note" prefetch={false}>
          <Icon name="images" />
          <span>{alt}</span>
        </Link>
      ) : null}
    </>
  );
  return (
    <>
      <header className="home-head">
        <div className="home-hello">
          {/* The page's h1 names the tenant, as every page's names itself; the greeting is the large line. */}
          <h1 className="kicker home-kicker">{tenantName}</h1>
          <p className="greet home-greet">{greeting(givenName, now)}</p>
          <p className="home-status">
            <span className={`home-dot home-dot-${waits ? 'wait' : band.tag ? 'live' : 'none'}`} aria-hidden="true" />
            <span>
              {band.heading}
              {band.lastPublished && !waits ? (
                <span className="home-muted">
                  {' '}
                  {t.overview.lastPublished} <time dateTime={band.lastPublished}>{formatOverviewTime(band.lastPublished, now)}</time>.
                </span>
              ) : null}
            </span>
          </p>
        </div>
        <div className="home-head-acts">
          {band.siteUrl ? (
            <a href={band.siteUrl} target="_blank" rel="noopener noreferrer" className="btn btn-line home-site">
              <span className="sr-only">{t.overview.viewSite}: </span>
              {siteLabel(band.siteUrl)}
              <Icon name="arrowUpRight" />
            </a>
          ) : null}
          {newTypes.length > 0 ? <NewEntryMenu tenantSlug={tenantSlug} types={newTypes} /> : null}
        </div>
      </header>

      {hasWork ? (
        <section className="home-card home-work" aria-labelledby="home-work-h">
          <div className="home-card-h">
            <h2 id="home-work-h">{t.home.waiting}</h2>
            {waits ? <span className="home-muted">{t.home.waitingNote}</span> : null}
          </div>
          {!waiting.ok ? <Notice tone="error">{t.editor.reference.loadError}</Notice> : null}
          <ul className="home-work-list">
            {waitingRows.map((row) => (
              <WorkRow key={row.id} row={row} tenantSlug={tenantSlug} tenantId={tenantId} structure={structure} typeLabel={typeLabel} thumbs={thumbs} overview={overview} now={now} draft={false} />
            ))}
            {draftRows.map((row) => (
              <WorkRow key={row.id} row={row} tenantSlug={tenantSlug} tenantId={tenantId} structure={structure} typeLabel={typeLabel} thumbs={thumbs} overview={overview} now={now} draft />
            ))}
          </ul>
          {showingWaiting ? (
            <Link href={base} className="home-more">
              {t.entries.filter.clear}
            </Link>
          ) : waitingTotal > waitingRows.length ? (
            <Link href={`${base}?breytingar=1`} className="home-more">
              {t.overview.showAll}
            </Link>
          ) : null}
          {trash || alt ? <div className="home-notes">{reminders}</div> : null}
        </section>
      ) : null}

      <div className={analytics ? 'home-grid' : 'home-grid home-grid-quiet'}>
        {analytics ? <div className="home-grid-an">{analytics}</div> : null}
        <div className="home-grid-main">{activity}</div>
        <div className="home-grid-side">
          {editors}
          {!hasWork && (trash || alt) ? (
            <section className="home-aside" aria-labelledby="home-notes-h">
              <h2 id="home-notes-h" className="home-aside-h">
                {t.home.attention}
              </h2>
              <div className="home-notes home-notes-col">{reminders}</div>
            </section>
          ) : null}
        </div>
      </div>

      <p className="home-help">
        {t.home.helpLine} <HelpDialog label={t.home.helpLink} className="home-help-link" />
      </p>
    </>
  );
}
