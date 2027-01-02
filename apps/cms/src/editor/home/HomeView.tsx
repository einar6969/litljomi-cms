import type { StructureNode } from '@litljomi/cms-schema';
import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { Confirmations, HeldBack, StaleLines } from '@/editor/ConfirmType';
import { EntryThumb } from '@/editor/EntryThumb';
import { compactPillLabel, counted, entryPill, formatOverviewTime, isSingular, siteLabel, TRASH_WARNING_DAYS, type OverviewEntry, type Read } from '@/editor/overview';
import { waitingLine } from '@/editor/media/alt-round';
import { dayDistance, DUE_LISTED, LISTED, shownOf, SHOWN, type Note, type People } from '@/editor/people';
import type { HomePeople } from '@/editor/server/home-people';
import type { TenantOverviewData } from '@/editor/server/tenant-overview';
import { editingHref, listedName, singleName, type NewEntryType } from '@/editor/structure';
import { t } from '@/i18n/is';
import { formatDayHeading, reykjavikParts } from '@/lib/icelandic-date';
import { HelpDialog } from '@/ui/HelpDialog';
import { Icon } from '@/ui/Icon';
import { LinkPending } from '@/ui/LinkPending';
import { NewEntryMenu } from './NewEntryMenu';
import { PendingActions } from './PendingActions';
import { Agenda } from './Agenda';
import { Changes } from './Changes';
import { LinksLine } from './LinksLine';
import { linksPutAway } from './links-line';
import { checkedLine } from './quiet';
import { UnreadLine, WaitingLine } from './WaitingLine';
import { WhoAndWhen } from './Who';

/**
 * The greeting by the clock in Reykjavík: „Góðan daginn, Anna.“ from 05:00, „Gott kvöld, Anna.“ from
 * 18:00 and „Gaman að sjá þig, Anna.“ from midnight; for an account without a name, the same without it.
 */
export function greeting(givenName: string | null | undefined, now: Date): string {
  const { hour } = reykjavikParts(now)!;
  const time = hour < 5 ? 'night' : hour < 18 ? 'day' : 'evening';
  return givenName ? t.tenant.greetingNamed[time].replace('{name}', () => givenName) : t.tenant.greeting[time];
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
  userId: string;
  tenantName: string;
  givenName: string | null;
  structure: StructureNode[];
  typeLabel: (type: string) => string | undefined;
  /** The types „Ný færsla“ offers (`homeEntryTypes`). */
  newTypes: readonly NewEntryType[];
  overview: TenantOverviewData;
  /** The images that wait for an alt text; null when they could not be counted. */
  missingAlt: number | null;
  /** Whether the tenant asks for photos, and how many that were sent wait; null when they could not be counted. */
  photos: { offered: boolean; waiting: number | null };
  now: Date;
  /** What waits besides entries, and what others have changed (editor/server/home-people.ts). */
  together: HomePeople;
  /** The newest note on each entry row. */
  notes: Read<ReadonlyMap<string, Note>>;
  /** The names, for who wrote a note and who changed an entry; each waits in its own boundary. */
  peoplePromise: Promise<People>;
  /** „Sýna allar“ (`?breytingar=1`): everything of each kind, up to `LISTED`. */
  showAll: boolean;
  /** The cookie of a broken-link line that was put away (home/links-line.ts). */
  linksSeen?: string | undefined;
  /** What the tenant's module has that the quiet line may name. */
  has: { alts: boolean; review: boolean };
  /** The streamed parts, each in its own boundary: the figures, the timeline, the editors. */
  analytics: ReactNode | null;
  activity: ReactNode;
  editors: ReactNode;
};

/** „Birkir, í gær“: who wrote a note, and `when`. */
function NoteBy({ peoplePromise, userId, note, when }: { peoplePromise: Promise<People>; userId: string; note: Note; when: string }) {
  return (
    <span className="home-note-by">
      {/* The reader is known without the names. */}
      {note.author_id === userId ? (
        `${t.home.you}, ${when}`
      ) : (
        <Suspense fallback={when}>
          <WhoAndWhen peoplePromise={peoplePromise} id={note.author_id} when={when} />
        </Suspense>
      )}
    </span>
  );
}

function WorkRow({ row, tenantSlug, tenantId, structure, typeLabel, thumbs, overview, now, draft, note, peoplePromise, userId }: { userId: string; note: Note | undefined; peoplePromise: Promise<People>; row: OverviewEntry; tenantSlug: string; tenantId: string; structure: StructureNode[]; typeLabel: Props['typeLabel']; thumbs: ReadonlyMap<string, string | null>; overview: TenantOverviewData; now: Date; draft: boolean }) {
  const href = editingHref(structure, tenantSlug, row.type, row);
  const thumb = thumbs.get(row.id);
  // A single page's name is its type's label, which is not said twice.
  const label = singleName(structure, row.type) === undefined ? typeLabel(row.type) : undefined;
  const pill = entryPill(row, overview.status);
  const tag = draft ? t.entries.statuses.draft : compactPillLabel(pill.label);
  // A request gone wrong or on its way says so in its own words; a plain change can be published here.
  const canPublish = !draft && row.status === 'changed' && typeof row.draft_version === 'number' && !(overview.status.ok && overview.status.value.unproven.has(row.id));
  return (
    <li className="home-work-row">
      {thumb !== undefined ? <EntryThumb tenantSlug={tenantSlug} assetId={thumb} /> : <span className="row-thumb home-thumb-none" aria-hidden="true" />}
      <span className="home-work-main">
        <Link href={href} prefetch={false} className="home-work-title">
          {listedName(structure, row)}
          <LinkPending />
        </Link>
        <span className="home-work-meta">
          <span className={`home-tag home-tag-${draft ? 'draft' : pill.tone}`}>{tag}</span>
          {label ? ` · ${label}` : ''}
          {draft ? ` · ${t.home.neverPublished}` : ''} · <time dateTime={row.updated_at}>{formatOverviewTime(row.updated_at, now)}</time>
        </span>
        {note ? (
          <span className="home-work-note">
            <Icon name="note" />
            <span className="home-work-note-w">
              <span className="home-note-text">{note.text}</span>
              <NoteBy peoplePromise={peoplePromise} userId={userId} note={note} when={dayDistance(note.written_on, now)} />
            </span>
          </span>
        ) : null}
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
 * færsla“; then everything that waits for the editor, when anything does, what is set to happen by itself
 * (decision 113.1), and what others have changed
 * since their last visit (decision 117); then the figures and the most visited pages (where the module
 * has analytics), the timeline, and the editors. The parts that wait on others (Umami, the names) stream in their own boundaries.
 */
export function HomeView({ tenantSlug, tenantId, userId, tenantName, givenName, structure, typeLabel, newTypes, overview, missingAlt, photos, now, analytics, activity, editors, together, notes, peoplePromise, showAll, linksSeen, has }: Props) {
  const { band, waiting, waitingTotal, showingWaiting, drafts, draftsHeld, thumbs, trashSoon } = overview;
  const base = `/t/${encodeURIComponent(tenantSlug)}`;
  const again = showAll ? `${base}?breytingar=1` : base;
  const p = t.people;
  const waitingRows = waiting.ok ? waiting.value : [];
  const draftRows = drafts.ok ? drafts.value : [];
  const entriesUnread = !waiting.ok || !drafts.ok;
  const due = shownOf(together.due.ok ? together.due.value : [], SHOWN.notes, showAll, DUE_LISTED);
  // Said only beside the notes themselves: where they could not be read, that is what the page says.
  const moreDue = together.due.ok && together.moreDue;
  const stale = shownOf(together.stale.ok ? together.stale.value : [], SHOWN.stale, showAll);
  const notesUnread = !together.due.ok || !notes.ok;
  const soon = trashSoon.ok && trashSoon.value.count > 0 && trashSoon.value.soonest ? trashLine(trashSoon.value.count, trashSoon.value.soonest, now) : null;
  const alt = missingAlt !== null && missingAlt > 0 ? waitingLine(missingAlt).replace(/\.$/, '') : null;
  const sentPhotos = photos.waiting ? counted(photos.waiting, t.photoRequests.waiting) : null;
  const linksUnread = !together.links.ok;
  const { broken, repaired, newest } = together.links.ok && !linksPutAway(linksSeen, together.links.value.newest) ? together.links.value : { broken: 0, repaired: 0, newest: null };
  // Put away for a week, not mended: the page is then without the line, and never says that nothing waits.
  const linksKnown = together.links.ok && together.links.value.broken + together.links.value.repaired > 0;
  const brokenLinks = broken > 0 ? counted(broken, t.links.brokenCount) : null;
  const repairedLinks = repaired > 0 ? counted(repaired, t.links.repairedCount) : null;
  const hasWork =
    waitingRows.length > 0 || draftRows.length > 0 || entriesUnread || draftsHeld || notesUnread || due.shown.length > 0 || !together.stale.ok || stale.shown.length > 0 || soon !== null || !trashSoon.ok || alt !== null || missingAlt === null || sentPhotos !== null || photos.waiting === null || linksUnread || brokenLinks !== null || repairedLinks !== null;
  const waits = waitingTotal > 0;
  // The site's own state counts a change that is set to be published by itself, which waits for nobody here.
  const unpublished = band.viewChanges;
  // SI-02: nothing waits, and everything that could say otherwise was read.
  const { publishing } = overview;
  const { linksCheckedAt } = together;
  const quiet =
    !hasWork && !linksKnown && !waits && publishing.ok && together.agenda.ok && together.changes.ok && linksCheckedAt.ok
      ? checkedLine(now, { publishing: publishing.value, ...has, photos: photos.offered, linksCheckedAt: linksCheckedAt.value })
      : null;
  // A note that has its own line below is not said twice.
  const dueShown = new Set(due.shown.map(({ item }) => item.id));
  const noteOf = (id: string) => {
    const note = notes.ok ? notes.value.get(id) : undefined;
    return note && !dueShown.has(note.id) ? note : undefined;
  };
  const row = (entry: OverviewEntry, draft: boolean) => (
    <WorkRow key={entry.id} row={entry} tenantSlug={tenantSlug} tenantId={tenantId} structure={structure} typeLabel={typeLabel} thumbs={thumbs} overview={overview} now={now} draft={draft} note={noteOf(entry.id)} peoplePromise={peoplePromise} userId={userId} />
  );
  const moreBesideStale = !showAll && ((waiting.ok && waitingTotal > waitingRows.length) || draftsHeld || due.hidden > 0 || moreDue);
  const staleTypes = together.stale.ok ? together.stale.value : [];
  const fewer = showAll && (showingWaiting || draftsHeld || due.shown.length > SHOWN.notes || stale.shown.length > SHOWN.stale);
  return (
    <Confirmations>
      <header className="home-head">
        <div className="home-hello">
          {/* The page's h1 names the tenant, as every page's names itself; the greeting is the large line. */}
          <h1 className="kicker home-kicker">{tenantName}</h1>
          <p className="greet home-greet" tabIndex={-1}>{greeting(givenName, now)}</p>
          <p className="home-status">
            <span className={`home-dot home-dot-${unpublished ? 'wait' : band.tag ? 'live' : 'none'}`} aria-hidden="true" />
            <span>
              {band.heading}
              {band.lastPublished && !unpublished ? (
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
          <ul className="home-work-list">
            {waitingRows.map((entry) => row(entry, false))}
            {draftRows.map((entry) => row(entry, true))}
            {entriesUnread ? <UnreadLine id="home-entries-unread" message={t.editor.reference.loadError} href={again} /> : null}
            {notesUnread ? <UnreadLine id="home-notes-unread" message={p.notes.notRead} href={again} /> : null}
            {due.shown.map(({ item, entry }) => (
              <WaitingLine key={item.id} id={`home-due-${item.id}`} icon="calendar" href={editingHref(structure, tenantSlug, entry.type, entry)} action={t.home.open}>
                <span className="home-line-title">{listedName(structure, entry)}</span>
                <span className="home-line-note">
                  <span className="home-note-text">{item.text}</span>
                  <NoteBy peoplePromise={peoplePromise} userId={userId} note={item} when={formatDayHeading(`${item.written_on}T00:00:00Z`, now)} />
                </span>
              </WaitingLine>
            ))}
            {showAll && moreDue ? (
              <li className="home-line">
                <span className="home-line-i">
                  <Icon name="calendar" />
                </span>
                <span className="home-line-t">
                  <span className="home-line-title">{p.notes.more}</span>
                </span>
              </li>
            ) : null}
            {together.stale.ok ? null : <UnreadLine id="home-stale-unread" message={p.review.notRead} href={again} />}
            <StaleLines
              tenantSlug={tenantSlug}
              userId={userId}
              limit={showAll ? LISTED : SHOWN.stale}
              types={staleTypes.map(({ type, reviewed }) => ({
                type,
                label: typeLabel(type) ?? type,
                text: (reviewed.by === 'confirmation' ? p.review.confirmed : p.review.changed).replace('{when}', dayDistance(reviewed.on, now)),
                href: `${base}/${encodeURIComponent(type)}`,
              }))}
            />
            {missingAlt === null ? <UnreadLine id="home-alts-unread" message={p.altsNotRead} href={again} /> : null}
            {alt ? (
              <WaitingLine id="home-alts" icon="images" href={`${base}/assets/alt`} action={p.writeAlts}>
                <span className="home-line-title">{alt}</span>
              </WaitingLine>
            ) : null}
            {photos.waiting === null ? <UnreadLine id="home-photos-unread" message={t.photoRequests.notRead} href={again} /> : null}
            {sentPhotos ? (
              <WaitingLine id="home-photos" icon="upload" href={`${base}/assets/requests`} action={t.photoRequests.see}>
                <span className="home-line-title">{sentPhotos}</span>
              </WaitingLine>
            ) : null}
            {linksUnread ? <UnreadLine id="home-links-unread" message={t.links.notRead} href={again} /> : null}
            {brokenLinks || repairedLinks ? (
              <LinksLine tenantSlug={tenantSlug} newest={newest}>
                <span className="home-line-title">{brokenLinks ?? repairedLinks}</span>
                {brokenLinks && repairedLinks ? <span className="home-line-meta">{repairedLinks}</span> : null}
              </LinksLine>
            ) : null}
            {trashSoon.ok ? null : <UnreadLine id="home-trash-unread" message={p.trashNotRead} href={again} />}
            {soon ? (
              <WaitingLine id="home-trash" icon="trash" href={`${base}/trash`} action={p.review.look}>
                <span className="home-line-title">{soon}</span>
              </WaitingLine>
            ) : null}
          </ul>
          {showAll ? (
            fewer ? (
              <Link href={base} className="home-more">
                {t.overview.showFewer}
              </Link>
            ) : null
          ) : (
            <HeldBack other={moreBesideStale} types={staleTypes.map(({ type }) => type)} limit={SHOWN.stale}>
              <Link href={`${base}?breytingar=1`} className="home-more">
                {t.overview.showAll}
              </Link>
            </HeldBack>
          )}
        </section>
      ) : null}

      {quiet ? (
        <section className="home-card home-quiet" aria-label={t.home.waiting}>
          <Icon name="check" />
          <p suppressHydrationWarning>
            <span className="home-quiet-head">{t.home.quiet.head}</span> <span className="home-muted">{quiet}</span>
          </p>
        </section>
      ) : null}

      <Agenda agenda={together.agenda} tenantSlug={tenantSlug} structure={structure} showAll={showAll} now={now} />

      <Changes changes={together.changes} thumbs={together.changeThumbs} status={overview.status} peoplePromise={peoplePromise} tenantSlug={tenantSlug} structure={structure} typeLabel={typeLabel} showAll={showAll} now={now} />

      <div className={analytics ? 'home-grid' : 'home-grid home-grid-quiet'}>
        {analytics ? <div className="home-grid-an">{analytics}</div> : null}
        <div className="home-grid-main">{activity}</div>
        <div className="home-grid-side">
          {editors}
        </div>
      </div>

      <p className="home-help">
        {t.home.helpLine} <HelpDialog label={t.home.helpLink} className="home-help-link" />
      </p>
    </Confirmations>
  );
}
