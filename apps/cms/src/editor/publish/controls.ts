// The publishing controls of stage 6, B.2 (Einar, 2026-12-28; docs/design-system.md, "The entry
// editor"): two lines and one action. „Vefurinn“ says what visitors see and whether the site has
// proven it; „Uppkast“ what is saved here and whether it differs from that. The action is „Birta“ when
// the draft differs from what is published, otherwise „Opna á vef“. Retries the system makes by itself
// are a state, never an action; „Reyna aftur“ at the site line asks for what is published to be sent
// again (`api.request_redeliver`, decision 107.4) only where that can help, and a green „Reyna aftur“
// publishes again after a publish that failed before its commit.
//
// Derived from what `usePublication` knows: the request's own state as `displayState` gives it (so
// nothing here is confirmed that status.ts does not confirm), its row, the last decided state of the
// site this page saw, and the draft. Nothing is said to be on the site, or gone from it, before its
// proof (§7.4): a withdrawal reads „Tekið af vef“ only once confirmed, and a version left out of the
// release never gives the site line its time. The pill below 1280 px follows the same rule: the site's
// state wins whenever it is not confirmed, and only a confirmed site reads „Á vef“ or „Óbirt“.
import { t } from '@/i18n/is';
import { formatDate, formatDayMonth, formatTime, reykjavikParts, type ReykjavikParts } from '@/lib/icelandic-date';
import type { BadgeTone } from '@/ui/StatusBadge';
import { isSingular } from '../overview';
import { displayState, endedBeforeCommit, type DisplayState, type PublicationStatusRow } from './status';

const c = t.publish.controls;

/** A line's mark at its right: a word with its sign. `pending` turns (a spinner); `neutral` is the word alone. */
export type Mark = { label: string; tone: 'ok' | 'pending' | 'warning' | 'error' | 'neutral' };

/** A sentence under a line: quiet, or red where something went wrong. */
export type Detail = { text: string; tone: 'muted' | 'error' };

export type ControlsInput = {
  /**
   * The state of the request this page shows, as `displayState` gives it (or IN_PROGRESS while this
   * page's own request has no row yet); null when none is known. Not folded with the draft's changes.
   */
  request: DisplayState | null;
  /** The row that state is of, or null (none yet, or this page's own request still without its row). */
  row: PublicationStatusRow | null;
  /**
   * The last committed request this page knows of, decided or not (`usePublication`'s `siteRow`): what
   * the site's state is read by when the latest request ended before its commit and so says nothing of it.
   * Null when nothing of the site is known: then no version is stated.
   */
  siteRow: PublicationStatusRow | null;
  /** A status read has answered: before it nothing is claimed. */
  loaded: boolean;
  /** The entry has a published revision now (from the commit of its publish on, until the commit of a withdrawal). */
  published: boolean;
  /** The entry was ever published (its history has a revision): withdrawn rather than never published. */
  everPublished: boolean;
  /** The draft differs from what is published: saved changes, or an edit on its way to being saved. */
  changed: boolean;
  /**
   * When the published revision was committed, or null when the page does not know it. While a
   * withdrawal is not yet confirmed, the revision that was on the site (the history is read again once
   * the withdrawal is decided).
   */
  publishedAt: string | null;
  /** The tenant's switch `send_again` is on (asked by the page; off when it could not be read). */
  sendAgain: boolean;
  /**
   * A request is being sent or is not yet committed (`usePublication`'s `publishing`): only this holds
   * back the action. A committed request on its way, retried or given up on holds back nothing.
   */
  publishing: boolean;
  /** What is being sent or not yet committed is a send again (no publish of the draft). */
  redelivering: boolean;
  /** How many fields a refused publish names, as the form places them (0 when not refused). */
  refusedFields: number;
  /** All a refused publish named was texts over their limit, and the form holds each within it now: the draft's line says nothing of it. */
  refusalSettled?: boolean;
  now: Date;
};

export type Controls = {
  /**
   * `value`: what visitors see, or '' when that is not known (a version left out, a withdrawal not yet
   * confirmed). `summary`: the phone's line after „Vefurinn:“ ('' for none). `retry`: „Reyna aftur“
   * at the site line, a send again; it stays while its own request is sent, inert (`publishing`).
   * `share`: the site has confirmed the publication („Staðfest“), so the entry's address there may be
   * offered for copying and sharing (ST-02); never before that proof.
   */
  site: { value: string; summary: string; muted: boolean; mark: Mark | null; detail: Detail | null; retry: boolean; share: boolean };
  draft: { value: string; dot: boolean; mark: Mark | null; detail: Detail | null };
  /** The one action: publish the draft, publish again after a failure before the commit, the site, or wait. */
  action: 'publish' | 'retry' | 'open' | 'publishing';
  pill: { label: string; tone: BadgeTone };
  /** The phone's bar has room for one sentence under its summary line: what matters most of the details. */
  note: Detail | null;
  /**
   * The request's failure is one the two lines say themselves (a delivery not confirmed or left out, a
   * publish or a send again that failed before its commit): the strip under the bar, which says it at
   * every width where the lines are not in view, steps aside where they are (the column).
   */
  lined: boolean;
  /**
   * The phone's line under its summary says that same failure (a delivery not confirmed or left out,
   * nothing typed since): the strip steps aside below 1024 px too. A publish or a send again that failed
   * before its commit keeps the strip there, which names it.
   */
  noted: boolean;
};

/** What the site's state is, as the site line and the pill read it. */
export type SiteKind = 'confirmed' | 'onTheWay' | 'retrying' | 'notConfirmed' | 'leftOut' | 'warning' | 'removed';

const dayNumber = ({ year, month, day }: ReykjavikParts): number => Date.UTC(year, month - 1, day) / 86_400_000;

/** „í dag kl. 09:14“, „í gær kl. 14:37“, „2. nóv. kl. 13:12“, or with the year when it is not `now`'s. */
export function siteTime(iso: string, now: Date): string {
  const date = new Date(iso);
  const then = reykjavikParts(date);
  const today = reykjavikParts(now);
  if (then === null || today === null) return '';
  const daysAgo = dayNumber(today) - dayNumber(then);
  const day = daysAgo === 0 ? t.overview.today : daysAgo === 1 ? t.overview.yesterday : (then.year === today.year ? formatDayMonth : formatDate)(date);
  return c.at.replace('{day}', day).replace('{time}', formatTime(date));
}

/** A version by its time, after „frá“: always the date, „27. des. kl. 13:58“, which „í gær“ doesn't follow. */
export function versionTime(iso: string, now: Date): string {
  const date = new Date(iso);
  const sameYear = reykjavikParts(date)?.year === reykjavikParts(now)?.year;
  return t.publish.controls.at.replace('{day}', (sameYear ? formatDayMonth : formatDate)(date)).replace('{time}', formatTime(date));
}

/**
 * What the page says once after a restore (OB-01): the version is in the draft, and what to do next.
 * „Birtu til að setja hana á vefinn“ unless the draft is now what is published with nothing typed since,
 * where there is nothing to publish and the draft's line beside it says „Engar óbirtar breytingar“.
 * Neither sentence says what the site shows: that is the site line's, by its proof (§7.4, decision 111.3).
 */
export function restoredLine(restoredAt: string, draft: { published: boolean; changed: boolean }, now: Date): string {
  const h = t.editor.history;
  return (draft.published && !draft.changed ? h.restoredSame : h.restored).replace('{when}', versionTime(restoredAt, now));
}

/** The same for a replaced draft that was taken back (§5.5), named by when it was last saved. */
export const takenLine = (savedAt: string, now: Date): string => t.editor.history.replaced.taken.replace('{when}', versionTime(savedAt, now));

/** The site's state from a request that reached its commit, or is on its way to it. */
function stateOf(request: DisplayState, row: PublicationStatusRow | null): { kind: SiteKind; detail: Detail | null } | null {
  const p = t.publish;
  const unpublish = row?.action === 'unpublish';
  switch (request.label) {
    case p.inProgress:
    case p.revalidated:
    case p.checkPending:
      return { kind: 'onTheWay', detail: null };
    case p.notConfirmedRetrying:
      // The approved sentence speaks of the new version („hana“); a withdrawal keeps its own words.
      return { kind: 'retrying', detail: { text: unpublish ? (request.detail ?? '') : c.retryingDetail, tone: 'muted' } };
    case p.live:
      return { kind: 'confirmed', detail: null };
    case p.removed:
      return { kind: 'removed', detail: null };
    case p.deliveryFailed:
      // §7.1: left out of the release because of its content; else 24 hours of failed builds,
      // notifications or live checks (M3-02, M3-03), and the administrator was alerted. Either way the
      // system tries no more by itself, and the sentence says so (OB-05).
      if (!unpublish && row?.omitted) return { kind: 'leftOut', detail: { text: c.leftOutDetail, tone: 'error' } };
      return { kind: 'notConfirmed', detail: { text: c.exhaustedDetail, tone: 'error' } };
    case p.notConfirmed:
      // „The system tried for a day“ only when it did; a release superseded before its check, or a
      // later change's proof that ran out, keeps the words that say what is known.
      return { kind: 'notConfirmed', detail: { text: row?.retries_exhausted ? c.exhaustedDetail : (request.detail ?? p.notConfirmedDetail), tone: 'error' } };
    default:
      // No site connected, nothing checked, a check that ran out on a site connected later: nothing
      // the sweep or a send again can prove. Never confirmed, never an error.
      if (request.tone === 'warning') return { kind: 'warning', detail: { text: request.label === p.noSite ? p.noSite : (request.detail ?? request.label), tone: 'muted' } };
      if (request.tone === 'pending') return { kind: 'onTheWay', detail: null };
      return null;
  }
}

/**
 * The site's state as the last committed request has it, whatever came after it: what the controls show
 * once a request has ended before its commit, and what the history says of its newest row (decision
 * 111.4). A send again is offered only where the site has not confirmed, so one that ended so leaves it
 * not confirmed, whatever else is known. Null when nothing of the site is known.
 */
export function committedSite(row: PublicationStatusRow | null, siteRow: PublicationStatusRow | null): { kind: SiteKind; detail: Detail | null } | null {
  const known = row?.status === 'committed' ? row : siteRow;
  const site = known ? stateOf(displayState(known), known) : null;
  if (row?.action === 'redeliver' && endedBeforeCommit(row)) return { kind: site?.kind === 'leftOut' ? 'leftOut' : 'notConfirmed', detail: { text: t.publish.requestFailed, tone: 'error' } };
  return site;
}

const MARKS: Record<Exclude<SiteKind, 'removed'>, Mark> = {
  confirmed: { label: c.confirmed, tone: 'ok' },
  onTheWay: { label: c.onTheWay, tone: 'pending' },
  retrying: { label: c.retrying, tone: 'pending' },
  notConfirmed: { label: c.notConfirmed, tone: 'error' },
  leftOut: { label: c.leftOut, tone: 'error' },
  warning: { label: c.notConfirmed, tone: 'warning' },
};

/** The two lines, the action and the pill for the entry's state (board B7Stond). */
export function publishControls(input: ControlsInput): Controls {
  const { request, row, siteRow, loaded, published, everPublished, changed, sendAgain, publishing, redelivering, refusedFields, now } = input;

  // A request that ended before its commit changed nothing on the site, and says nothing of it: the
  // site's state is then the last committed one's.
  const beforeCommit = row !== null && endedBeforeCommit(row);
  const redeliverEnded = beforeCommit && row.action === 'redeliver';
  const known = beforeCommit ? siteRow : row;
  const site = beforeCommit ? committedSite(row, siteRow) : request ? stateOf(request, row) : null;
  const kind = site?.kind ?? null;
  // Published, or once, and nothing of the site known: no version is stated, and the mark says so quietly.
  const unknown = kind === null && (published || everPublished);
  const unresolved = kind === 'notConfirmed' || kind === 'leftOut' || kind === 'retrying';

  // A send again: what is published, delivered again and proven; no new revision. Only where the
  // entry is published with nothing unpublished (else „Birta“ sends the new version and resolves it),
  // the delivery reached its commit and was given up on, the entry was not left out for its content,
  // something is checked on a connected site, and the tenant's switch is on; or again after a send
  // again that failed or was superseded before its commit (not one the database rejected).
  const deliveryGivenUp =
    kind === 'notConfirmed' && known !== null && known.status === 'committed' && known.action !== 'unpublish' && !known.omitted && known.nothing_checked === false && known.site_count > 0;
  const redeliverAgain = redeliverEnded && row.status === 'failed' && kind !== 'leftOut';
  const retry = sendAgain && published && !changed && (deliveryGivenUp || redeliverAgain);

  // What visitors see. A version's time only from what is known of the site: this publish's own
  // committed version (on its way, retried or given up on, with its mark), or a decided one. Never a
  // version left out of the release, nor any while nothing of the site is known; and while a request
  // has not reached its commit, or a withdrawal is undecided, only a version the site confirmed. „Tekið
  // af vef“ only once the withdrawal is confirmed. Otherwise nothing, with the mark.
  const preCommit = row === null ? request !== null && request.tone === 'pending' : row.status === 'pending' || row.status === 'validating';
  const withdrawal = known !== null && known.action === 'unpublish' && kind !== 'removed';
  const siteConfirmed = siteRow !== null && siteRow.action !== 'unpublish' && displayState(siteRow).label === t.publish.live;
  const timeKnown = kind !== 'leftOut' && !unknown && (preCommit || withdrawal ? siteConfirmed : true);
  const versionAt = timeKnown ? publishedTime(input, preCommit || withdrawal ? siteRow : known) : null;
  const version = versionAt === null ? '' : c.version.replace('{when}', versionTime(versionAt, now));
  const siteValue =
    kind === 'removed' && known
      ? `${t.publish.removed} ${siteTime(known.requested_at, now)}`
      : timeKnown && (published || withdrawal)
        ? version
        : !published && !everPublished
          ? c.notOnSite
          : '';
  const summary = siteValue === '' ? '' : versionAt !== null && siteValue === version ? siteTime(versionAt, now) : siteValue.charAt(0).toLowerCase() + siteValue.slice(1);

  // The draft. A publish that failed before its commit is said here, where nothing changed.
  const failedPublish = row !== null && row.status === 'failed' && row.action === 'publish';
  const refused = row !== null && row.status === 'failed_validation' && input.refusalSettled !== true;
  const draftValue = !published ? (everPublished ? t.publish.none : c.neverPublished) : changed ? t.publish.changed : c.noChanges;
  const draftMark: Mark | null = failedPublish
    ? { label: c.failed, tone: 'error' }
    : refused
      ? { label: refusedFields > 0 ? (isSingular(refusedFields) ? c.fieldsOne : c.fieldsMany).replace('{n}', String(refusedFields)) : t.publish.invalid.replace(/:\s*$/, ''), tone: 'error' }
      : null;
  const draftDetail: Detail | null = failedPublish
    ? { text: c.nothingChanged, tone: 'error' }
    : published && changed && unresolved
      ? { text: c.publishResolves, tone: 'muted' }
      : null;
  // Where „Reyna aftur“ stands at the line, the sentence that the system gave up names it (OB-05).
  const siteDetail: Detail | null = retry && site?.detail?.text === c.exhaustedDetail ? { text: c.exhaustedRetryDetail, tone: 'error' } : (site?.detail ?? null);

  const action: Controls['action'] = publishing && !redelivering ? 'publishing' : failedPublish ? 'retry' : changed || !published ? 'publish' : 'open';
  const ownFailure = !beforeCommit && (kind === 'notConfirmed' || kind === 'leftOut');

  return {
    site: {
      value: siteValue,
      summary,
      muted: siteValue === '' || siteValue !== version,
      mark: kind && kind !== 'removed' ? MARKS[kind] : unknown && loaded ? { label: c.notConfirmed, tone: 'neutral' } : null,
      detail: siteDetail,
      retry,
      share: kind === 'confirmed' && published,
    },
    draft: { value: draftValue, dot: published && changed, mark: draftMark, detail: draftDetail },
    action,
    pill: pillOf(kind, loaded, published, everPublished, changed),
    note: draftDetail ?? (siteDetail?.tone === 'error' ? siteDetail : null),
    lined: request?.tone === 'error' && (ownFailure || failedPublish || redeliverEnded),
    noted: request?.tone === 'error' && ownFailure && siteDetail !== null && (draftDetail ?? siteDetail) === siteDetail,
  };
}

/**
 * When the version on the site was published: the history's current revision, or the publish just
 * committed where the history has not caught up yet; null when the page does not know.
 */
function publishedTime({ publishedAt }: ControlsInput, known: PublicationStatusRow | null): string | null {
  const committed = known?.status === 'committed' && known.action === 'publish' ? known.requested_at : null;
  return committed !== null && (publishedAt === null || Date.parse(publishedAt) < Date.parse(committed)) ? committed : publishedAt;
}

function pillOf(kind: SiteKind | null, loaded: boolean, published: boolean, everPublished: boolean, changed: boolean): Controls['pill'] {
  const p = c.pill;
  switch (kind) {
    case 'onTheWay':
      return { label: p.onTheWay, tone: 'pending' };
    case 'retrying':
      return { label: p.retrying, tone: 'pending' };
    case 'notConfirmed':
    case 'leftOut':
      return { label: p.notConfirmed, tone: 'error' };
    case 'warning':
      return { label: p.notConfirmed, tone: 'warning' };
    case 'confirmed':
      return changed ? { label: p.changed, tone: 'warning' } : { label: p.onSite, tone: 'ok' };
    case 'removed':
      return { label: p.withdrawn, tone: 'neutral' };
    default:
      // Before the first read nothing is claimed. After it, „Á vef“ and „Óbirt“ need a confirmed site,
      // and „Tekið af vef“ a confirmed withdrawal: an entry published, or once published, whose proof
      // is not known reads „Ekki staðfest“, quietly.
      if (!loaded) return { label: t.publish.loading, tone: 'neutral' };
      if (published || everPublished) return { label: p.notConfirmed, tone: 'neutral' };
      return { label: p.notOnSite, tone: 'neutral' };
  }
}
