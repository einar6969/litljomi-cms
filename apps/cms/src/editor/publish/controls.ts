// The publishing controls of stage 6, B.2 (Einar, 2026-12-28; docs/design-system.md, "The entry
// editor"): two lines and one action. „Vefurinn“ says what visitors see and whether the site has
// proven it; „Uppkast“ what is saved here and whether it differs from that. The action is „Birta“ when
// the draft differs from what is published, otherwise „Opna á vef“. Retries the system makes by itself
// are a state, never an action; „Reyna aftur“ at the site line asks for what is published to be sent
// again (`api.request_redeliver`, decision 107.4) only where that can help, and a green „Reyna aftur“
// publishes again after a publish that failed before its commit.
//
// Derived from what `usePublication` knows: the request's own state as `displayState` gives it (so
// nothing here is confirmed that status.ts does not confirm), its row, and the draft. The pill below
// 1280 px follows the same rule: the site's state wins whenever it is not confirmed.
import { t } from '@/i18n/is';
import { formatDate, formatDayMonth, formatTime, reykjavikParts, type ReykjavikParts } from '@/lib/icelandic-date';
import type { BadgeTone } from '@/ui/StatusBadge';
import { isSingular } from '../overview';
import type { DisplayState, PublicationStatusRow } from './status';

const c = t.publish.controls;

/** A line's mark at its right: a word with its sign. `pending` turns (a spinner). */
export type Mark = { label: string; tone: 'ok' | 'pending' | 'warning' | 'error' };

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
  /** The entry has a published revision now. */
  published: boolean;
  /** The entry was ever published (its history has a revision): withdrawn rather than never published. */
  everPublished: boolean;
  /** The draft differs from what is published: saved changes, or an edit on its way to being saved. */
  changed: boolean;
  /** When the published revision was committed, or null when the page does not know it. */
  publishedAt: string | null;
  /** The tenant's switch `send_again` is on (asked by the page; off when it could not be read). */
  sendAgain: boolean;
  /** A request is being sent or is on its way: no control may start another. */
  inFlight: boolean;
  /** What is on its way is a send again (no publish of the draft). */
  redelivering: boolean;
  /** How many fields a refused publish names, as the form places them (0 when not refused). */
  refusedFields: number;
  now: Date;
};

export type Controls = {
  /** `retry`: „Reyna aftur“ at the site line, a send again; disabled while `inFlight`. */
  /** `summary`: the phone's line after „Vefurinn:“, the time alone when published. */
  site: { value: string; summary: string; muted: boolean; mark: Mark | null; detail: Detail | null; retry: boolean };
  draft: { value: string; dot: boolean; mark: Mark | null; detail: Detail | null };
  /** The one action: publish the draft, publish again after a failure before the commit, the site, or wait. */
  action: 'publish' | 'retry' | 'open' | 'publishing';
  pill: { label: string; tone: BadgeTone };
  /** The phone's bar has room for one sentence under its summary line: what matters most of the details. */
  note: Detail | null;
  /** The request failed in a way neither line says (a refusal, superseded, rejected): today's strip under the bar says it. */
  strip: boolean;
};

/** What the site's state is, as the site line and the pill read it. */
type SiteKind = 'confirmed' | 'onTheWay' | 'retrying' | 'notConfirmed' | 'leftOut' | 'warning';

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

const DECIDED_BEFORE_COMMIT = new Set(['failed_validation', 'superseded', 'rejected', 'failed']);

/**
 * The site's state from the request's: only a request that reached the commit, or is on its way to it,
 * says anything about the site. A request that failed before its commit changed nothing there, but the
 * view's row is then that request, so what the site showed before is not known: no mark.
 */
function siteState(request: DisplayState | null, row: PublicationStatusRow | null): { kind: SiteKind; detail: Detail | null } | null {
  if (request === null) return null;
  if (row !== null && DECIDED_BEFORE_COMMIT.has(row.status)) return null;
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
      return null;
    case p.deliveryFailed:
      // §7.1: left out of the release because of its content; else 24 hours of failed builds,
      // notifications or live checks (M3-02, M3-03), and the administrator was alerted.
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

const MARKS: Record<SiteKind, Mark> = {
  confirmed: { label: c.confirmed, tone: 'ok' },
  onTheWay: { label: c.onTheWay, tone: 'pending' },
  retrying: { label: c.retrying, tone: 'pending' },
  notConfirmed: { label: c.notConfirmed, tone: 'error' },
  leftOut: { label: c.leftOut, tone: 'error' },
  warning: { label: c.notConfirmed, tone: 'warning' },
};

/** The two lines, the action and the pill for the entry's state (board B7Stond). */
export function publishControls(input: ControlsInput): Controls {
  const { request, row, published, everPublished, changed, sendAgain, inFlight, redelivering, refusedFields, now } = input;
  const site = siteState(request, row);
  const kind = site?.kind ?? null;
  const unresolved = kind === 'notConfirmed' || kind === 'leftOut' || kind === 'retrying';

  // A send again: what is published, delivered again and proven; no new revision. Only where the
  // entry is published with nothing unpublished (else „Birta“ sends the new version and resolves it),
  // the delivery reached its commit and was given up on, the entry was not left out for its content,
  // something is checked on a connected site, and the tenant's switch is on.
  const redeliverFailed = row?.action === 'redeliver' && row.status === 'failed';
  const deliveryGivenUp =
    kind === 'notConfirmed' && row !== null && row.status === 'committed' && row.action !== 'unpublish' && !row.omitted && row.nothing_checked === false && row.site_count > 0;
  // While a request is on its way it stays where it is, disabled (`inFlight`), so the focus is not lost;
  // the state it answers then leaves it out.
  const retry = sendAgain && published && !changed && (deliveryGivenUp || redeliverFailed);

  const when = siteWhen(input);
  const siteValue = published
    ? c.version.replace('{when}', when)
    : row?.action === 'unpublish' && row.status === 'committed'
      ? `${t.publish.removed} ${siteTime(row.requested_at, now)}`
      : c.notOnSite;
  const summary = published ? when : siteValue.charAt(0).toLowerCase() + siteValue.slice(1);
  const siteDetail = site?.detail ?? (redeliverFailed || (row?.action === 'redeliver' && row.status === 'rejected') ? { text: t.publish.requestFailed, tone: 'error' as const } : null);

  // The draft. A publish that failed before its commit is said here, where nothing changed.
  const failedPublish = row !== null && row.status === 'failed' && row.action === 'publish';
  const refused = row !== null && row.status === 'failed_validation';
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

  const action: Controls['action'] = inFlight && !redelivering ? 'publishing' : failedPublish ? 'retry' : changed || !published ? 'publish' : 'open';

  return {
    site: { value: siteValue, summary, muted: !published, mark: kind ? MARKS[kind] : null, detail: siteDetail, retry },
    draft: { value: draftValue, dot: published && changed, mark: draftMark, detail: draftDetail },
    action,
    pill: pillOf(kind, published, everPublished, changed),
    note: draftDetail ?? (siteDetail?.tone === 'error' ? siteDetail : null),
    strip: request?.tone === 'error' && kind !== 'notConfirmed' && kind !== 'leftOut' && !failedPublish && row?.action !== 'redeliver',
  };
}

/** When the version on the site was published: the history's current revision, else the publish just decided. */
function siteWhen({ publishedAt, row, now }: ControlsInput): string {
  const at = publishedAt ?? (row?.status === 'committed' && row.action === 'publish' ? row.requested_at : null);
  return at === null ? t.entries.statuses.published : siteTime(at, now);
}

function pillOf(kind: SiteKind | null, published: boolean, everPublished: boolean, changed: boolean): Controls['pill'] {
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
    default:
      if (!published) return { label: everPublished ? p.withdrawn : p.notOnSite, tone: 'neutral' };
      // Published, its proof not known (no row, or a request that failed before its commit): never green.
      return changed ? { label: p.changed, tone: 'warning' } : { label: p.onSite, tone: 'neutral' };
  }
}
