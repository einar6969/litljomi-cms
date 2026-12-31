// What the editor is shown about an entry's publication (spec §6.3, §7.4; plan Task 25, decisions
// 35, 36.1, 36.4 and 37.8), derived from its row of `api.publication_status`. Success is never
// shown before its proof exists: "Birt á vef ✓" only when every active site's live_status is 'ok'
// for the request's delivered release. No text promises removal from caches ("Withdrawal and
// failure visibility").
// The constant only, from its own module: the package's index would bring the validators into the panel's bundle.
import { DRAFT_OUTDATED } from '@litljomi/cms-schema/src/upcast.ts';
import { SCHEDULE_LATE } from './schedule';
import { t } from '@/i18n/is';

/** What the entry's request asks. `redeliver` is „send again“: what is published, delivered again and proven as a publish is. */
export type RequestAction = 'publish' | 'unpublish' | 'redeliver';

export type RequestStatus = 'pending' | 'validating' | 'committed' | 'failed_validation' | 'superseded' | 'rejected' | 'failed';

/** One row of `api.publication_status` (20261116120000_site_entry_checks.sql): an entry's latest request. */
export type PublicationStatusRow = {
  request_id: string;
  tenant_id: string;
  entry_id: string;
  action: RequestAction;
  status: RequestStatus;
  error: unknown;
  requested_at: string;
  release_number: number | null;
  release_status: 'building' | 'delivered' | 'failed' | null;
  /** Delivery failed for this entry: the request's release, or a newer delivered one, recorded it in `releases.error.omitted` or `.fallback` (§7.1). */
  omitted: boolean;
  /** asset_missing only: the missing images' filenames. */
  missing_assets: string[] | null;
  /** The tenant's active sites, and how many of them are notified, live ok and not confirmed. */
  site_count: number;
  sites_notified: number;
  sites_live_ok: number;
  sites_not_confirmed: number;
  /**
   * The request will not be retried any more (M3-02): an active site's notification failed for 24
   * hours, or the request's build did.
   */
  retries_exhausted: boolean;
  /**
   * A site's live check missed (not_confirmed) and the sweep will check it again (M3-03): the
   * request's release is the tenant's latest delivered one and its retries are not exhausted.
   */
  live_retrying: boolean;
  /** The entry's newest request, shown or not: the view skips a superseded unpublish (M5-01). */
  latest_request_id: string;
  latest_action: RequestAction;
  /**
   * A7: the request's delivered release recorded that no page is checked for the entry (its type
   * has no site integration, or the module's checks were empty), so nothing proves it live.
   */
  nothing_checked: boolean;
  /**
   * Of `sites_not_confirmed`, the sites where the entry was published before the site was connected
   * (its release never reached them) and its own check there is still to run (pending) or ran out
   * (unconfirmed); 20261116120000_site_entry_checks.sql. Neither is a failed delivery.
   */
  sites_check_pending: number;
  sites_check_unconfirmed: number;
  /**
   * When the content the row speaks of was asked to be published: `requested_at`, but for a send again
   * (`redeliver`), which publishes nothing, the publish it repeats. The start page reads it; the panel does not.
   */
  content_requested_at?: string | null;
  /**
   * Stage 2b (20261227100000_status_by_content_proofs.sql): a later release changed the entry's content
   * (a caption, a referenced entry, shared state) and some active site has not been shown it yet
   * (`pending`), or its proof there ran out (`unconfirmed`). Null with the switch `status_by_content`
   * off for the tenant, when nothing later changed the entry, and in every row that is not a committed
   * publish or send again of a delivered release. Absent from an older view: read as null.
   */
  content_proof?: 'pending' | 'unconfirmed' | null;
};

/**
 * `pending` changes on its own; every other tone is final. `ok` is "Birt á vef ✓", `neutral` is
 * "Tekið af vef", `warning` is "Enginn vefur tengdur", a delivery with nothing checked (A7) or an
 * entry published before its site was connected whose checks there ran out, `error` every failure
 * (Task 32).
 */
export type DisplayState = {
  label: string;
  tone: 'pending' | 'ok' | 'neutral' | 'warning' | 'error';
  detail?: string;
  /** One line per thing the refusal is about, when there is more to say than the field (a reference). */
  lines?: string[];
  /**
   * Pending on the sweep's own check, not on the delivery: of an entry published before its site was
   * connected, or (stage 2b) of the content a later release gave the entry. Nothing waits to be
   * published and nothing failed (the overview counts neither), and neither button is held back.
   */
  reconciling?: true;
};

export type DisplayOptions = {
  /** The content type's field labels by key, to name the fields a validation failure is about. */
  fieldLabels?: Readonly<Record<string, string>>;
  /** Titles of referenced entries by id, as the panel read them; null for an entry with no title. */
  entryTitles?: Readonly<Record<string, string | null>>;
};

/** A refused reference as the worker records it (`error.refs`, §6.2 step 5). */
export type RefusedReference = { path: string; kind: 'entry' | 'asset'; id: string; reason: 'unpublished' | 'archived' | 'not_found' };

/** The columns the panel reads, in the view's order. */
export const PUBLICATION_STATUS_COLUMNS =
  'request_id, tenant_id, entry_id, action, status, error, requested_at, release_number, release_status, omitted, ' +
  'missing_assets, site_count, sites_notified, sites_live_ok, sites_not_confirmed, retries_exhausted, live_retrying, latest_request_id, latest_action, ' +
  'nothing_checked, sites_check_pending, sites_check_unconfirmed, content_proof';

/** "Í birtingu…": a request on its way. The panel also shows it while it waits for its own new request's row. */
export const IN_PROGRESS: Readonly<DisplayState> = Object.freeze({ label: t.publish.inProgress, tone: 'pending' });

/** Whether a row answers the request `awaiting` (null: none): it is that request, or the view skipped it (M5-01). */
export const answers = (row: PublicationStatusRow, awaiting: string | null): boolean => awaiting === null || row.request_id === awaiting || row.latest_request_id === awaiting;

const ENDED_BEFORE_COMMIT: ReadonlySet<RequestStatus> = new Set<RequestStatus>(['failed_validation', 'superseded', 'rejected', 'failed']);

/** Whether a request ended before its commit: it changed nothing on the site, and its row says nothing of it. */
export const endedBeforeCommit = (row: PublicationStatusRow | null): boolean => row !== null && ENDED_BEFORE_COMMIT.has(row.status);

/** True once the state can no longer change without a new request: polling stops. */
export const isFinal = (state: DisplayState): boolean => state.tone !== 'pending';

/**
 * The §7.4 state of an entry's latest request:
 *
 * - requested, validating, committed, and delivered but not every site notified → "Í birtingu…"
 *   (a release still building, or one that failed before delivery, links no request, so it is
 *   "committed" here too);
 * - every active site notified, a live check still running → "Bíður eftir vefnum";
 * - every active site's live_status ok → "Birt á vef ✓" (publish) or "Tekið af vef" (unpublish, neutral),
 *   unless no page is checked for the entry (A7): then "published, not confirmed" or "withdrawn, not
 *   confirmed", a final warning that says why (a row that does not say counts as nothing checked);
 *   and with stage 2b on, the tick only once what a later release gave the entry is proven too
 *   (`content_proof`): "Bíður eftir vefnum" until then, "Ekki staðfest á vef" if its proof ran out;
 * - left out of the release, or its retries exhausted (24 hours of failed builds, notifications or
 *   live checks, M3-02 and M3-03) → "Birting á vef mistókst";
 * - every site settled, and every one not confirmed a site the entry was published before it was
 *   connected to, where the sweep checks it itself (20261116120000_site_entry_checks.sql) → "Bíður
 *   athugunar á vefnum", pending, while any such check is still to run, then "Birt, ekki athugað á
 *   vef", a final warning, once they ran out. Never an error, and never the tick before its proof;
 * - every site settled, one not confirmed and checked again later (M3-03) → "Ekki enn staðfest á
 *   vef, reynt aftur…", pending (it changes on its own);
 * - every site settled, one not confirmed and no retry left (its release superseded by a newer
 *   one) → "Ekki staðfest á vef"; an unpublish is still checked after that (W1): within the hour
 *   after its release it shows the retry, after it "Ekki staðfest á vef" until the site confirms
 *   ("Tekið af vef") or the retries run out (the view, 20261104180000_withdrawal_confirmation.sql);
 * - delivered in a tenant with no active site → "Enginn vefur tengdur", a final warning (decision 39.3);
 * - a send again (`redeliver`, decision 107) reads as a publish in all of the above: the entry is on its
 *   way to the site with what is published of it, and proven the same way;
 * - the request's own failures: failed_validation, superseded, rejected, failed.
 *
 * A tenant with no active site never reaches a confirmed state: there is nothing to prove it on.
 *
 * The mail about a publish that has not arrived reads its state here (privileged/mail/publish-mail.ts),
 * and the database lists only the states that call for one: a state that is added or read otherwise here
 * may need the same in `due` of api.editor_mail_due (20261229120000_editor_mail.sql), by a new migration.
 * privileged/mail/__tests__/due-filter.integration.test.ts fails while the two differ.
 */
export function displayState(row: PublicationStatusRow, options: DisplayOptions = {}): DisplayState {
  switch (row.status) {
    case 'pending':
    case 'validating':
      return IN_PROGRESS;
    case 'committed':
      return deliveryState(row);
    case 'failed_validation':
      return invalidState(row, options.fieldLabels ?? {}, options.entryTitles ?? {});
    case 'superseded':
      // M5-01: the view skips a superseded repeat, so the publish it cancelled can be what is shown,
      // when no committed unpublish before it applies (then the view shows that unpublish).
      if (row.action === 'publish' && row.latest_action === 'unpublish') return { label: t.publish.cancelled, tone: 'neutral' };
      return { label: t.publish.superseded, tone: 'error' };
    case 'rejected':
      return { label: row.action === 'unpublish' ? t.publish.rejectedUnpublish : t.publish.rejected, tone: 'error' };
    case 'failed':
    default:
      // Fail closed: a status this display does not know is shown as failed, never as success.
      return { label: row.action === 'unpublish' ? t.publish.failedUnpublish : t.publish.failed, tone: 'error' };
  }
}

function deliveryState(row: PublicationStatusRow): DisplayState {
  const deliveryFailed: DisplayState = { label: t.publish.deliveryFailed, tone: 'error', detail: t.publish.deliveryFailedDetail };
  // §7.4, M3-02: a build that kept failing for 24 hours is not retried; the admin was alerted.
  if (row.release_status !== 'delivered') return row.retries_exhausted ? deliveryFailed : IN_PROGRESS;
  // §7.1: an entry left out of a release is never live. An unpublish has nothing to leave out.
  if (row.action !== 'unpublish' && row.omitted) return deliveryFailed;
  const sites = row.site_count;
  // Decision 39.3: nothing will ever confirm it, so the panel stops polling. Never a success.
  if (sites === 0) return { label: t.publish.noSite, tone: 'warning' };
  if (row.sites_live_ok === sites) {
    // A7, §7.4: the sites accepted the release, but no page was looked at for this entry.
    if (row.nothing_checked !== false) {
      return row.action !== 'unpublish'
        ? { label: t.publish.liveNothingChecked, tone: 'warning', detail: t.publish.liveNothingCheckedDetail }
        : { label: t.publish.removedNothingChecked, tone: 'warning', detail: t.publish.removedNothingCheckedDetail };
    }
    if (row.action === 'unpublish') return { label: t.publish.removed, tone: 'neutral', detail: t.publish.removedDetail };
    // Stage 2b: what a later release gave the entry is not proven on every site yet, or its proof
    // ran out. It only ever takes the tick away. The sweep proves it, not a request of the editor's:
    // pending holds back neither button, and nothing waits to be published (`reconciling`).
    if (row.content_proof === 'pending') return { label: t.publish.revalidated, tone: 'pending', reconciling: true };
    if (row.content_proof === 'unconfirmed') return { label: t.publish.notConfirmed, tone: 'error', detail: t.publish.notConfirmedDetail };
    return { label: t.publish.live, tone: 'ok' };
  }
  // §7.4, M3-02: the sweep stops retrying 24 hours after the first failure and alerts.
  if (row.retries_exhausted) return deliveryFailed;
  if (row.sites_live_ok + row.sites_not_confirmed === sites) {
    // Published before the site was connected, on every site not confirmed: the entry's own check
    // there decides (a row of an older view carries no counts, and is today's state).
    const pending = row.sites_check_pending ?? 0;
    const ranOut = row.sites_check_unconfirmed ?? 0;
    if (row.action !== 'unpublish' && row.sites_not_confirmed > 0 && pending + ranOut === row.sites_not_confirmed) {
      return pending > 0
        ? { label: t.publish.checkPending, tone: 'pending', detail: t.publish.checkPendingDetail, reconciling: true }
        : { label: t.publish.checkFinal, tone: 'warning', detail: t.publish.checkFinalDetail };
    }
    // M3-03: the sweep notifies the site again and re-runs the live check on M3-02's schedule.
    if (row.live_retrying) {
      const detail = row.action === 'unpublish' ? t.publish.notConfirmedRetryingUnpublishDetail : t.publish.notConfirmedRetryingDetail;
      return { label: t.publish.notConfirmedRetrying, tone: 'pending', detail };
    }
    const detail = row.action === 'unpublish' ? t.publish.notConfirmedUnpublishDetail : t.publish.notConfirmedDetail;
    return { label: t.publish.notConfirmed, tone: 'error', detail };
  }
  if (row.sites_notified === sites) return { label: t.publish.revalidated, tone: 'pending' };
  return IN_PROGRESS;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// A reference's location as the database records it: jsonpath with quoted keys, `$."field"…`,
// and a list item's position right after its field's key, `$."field"[2]…`.
const REF_FIELD = /^\$\."([A-Za-z0-9_-]{1,64})"(?:\[(\d{1,6})\])?/;

const REASONS = new Set(['unpublished', 'archived', 'not_found']);

/** The well-formed references of a recorded `invalid_reference` error, in order. */
export function refusedReferences(error: unknown): RefusedReference[] {
  if (!isObject(error) || !Array.isArray(error.refs)) return [];
  return error.refs.filter(
    (ref): ref is RefusedReference =>
      isObject(ref) && typeof ref.path === 'string' && (ref.kind === 'entry' || ref.kind === 'asset') && typeof ref.id === 'string' && REASONS.has(ref.reason as string),
  );
}

/** The ids of the entries a refused publish referred to, once each: the panel reads their titles. */
export function refusedEntryIds(row: PublicationStatusRow | null): string[] {
  if (!row || row.status !== 'failed_validation') return [];
  return [...new Set(refusedReferences(row.error).filter((ref) => ref.kind === 'entry').map((ref) => ref.id))];
}

/** The keys of the top-level fields a recorded validation error is about, in order, once each. */
function fieldKeysOf(error: Record<string, unknown>): string[] {
  const keys: string[] = [];
  if (Array.isArray(error.issues)) {
    for (const issue of error.issues) {
      const first = isObject(issue) && Array.isArray(issue.path) ? issue.path[0] : undefined;
      if (typeof first === 'string' && first !== '') keys.push(first);
    }
  }
  if (Array.isArray(error.refs)) {
    for (const ref of error.refs) {
      const match = isObject(ref) && typeof ref.path === 'string' ? REF_FIELD.exec(ref.path) : null;
      if (match) keys.push(match[1]!);
    }
  }
  return [...new Set(keys)];
}

/** "Tengd verk 3: „Vorhátíð“ er ekki birt." */
export function referenceLine(ref: RefusedReference, labels: Readonly<Record<string, string>>, titles: Readonly<Record<string, string | null>>): string | null {
  const match = REF_FIELD.exec(ref.path);
  if (!match) return null;
  const key = match[1]!;
  const label = Object.hasOwn(labels, key) ? labels[key]! : key;
  const field = match[2] === undefined ? label : t.editor.list.item.replace('{label}', label).replace('{n}', String(Number(match[2]) + 1));
  const p = t.publish.reference;
  let target: string;
  if (ref.kind === 'asset') target = p.image;
  else if (ref.reason !== 'not_found' && Object.hasOwn(titles, ref.id)) target = `„${titles[ref.id] || t.entries.untitled}“`;
  else target = p.unknownEntry;
  const reason = ref.kind === 'asset' || ref.reason === 'not_found' ? p.notFound : ref.reason === 'archived' ? p.archived : p.unpublished;
  return p.line.replace('{field}', field).replace('{target}', target).replace('{reason}', reason);
}

/** A field's name in a refusal: its editor label, or its key when it has none. Publish and preview name fields alike. */
export const fieldName = (key: string, labels: Readonly<Record<string, string>>): string => (Object.hasOwn(labels, key) ? labels[key]! : key);

/** The fields a refused preview names, joined as the publish refusal joins them; generic when none is known. */
export function previewRefusal(keys: readonly string[], labels: Readonly<Record<string, string>>): string {
  const names = keys.map((key) => fieldName(key, labels));
  return t.preview.invalid.replace('{reitir}', names.length > 0 ? names.join(', ') : t.publish.invalidGeneric);
}

function invalidState(row: PublicationStatusRow, labels: Readonly<Record<string, string>>, titles: Readonly<Record<string, string | null>>): DisplayState {
  const error = isObject(row.error) ? row.error : {};
  const named = (names: string[], detail?: string, lines?: string[]): DisplayState => ({
    label: `${t.publish.invalid} ${names.length > 0 ? names.join(', ') : t.publish.invalidGeneric}`,
    tone: 'error',
    ...(detail ? { detail } : {}),
    ...(lines && lines.length > 0 ? { lines } : {}),
  });
  if (error.code === 'asset_missing') {
    const files = (row.missing_assets ?? []).filter((f) => typeof f === 'string' && f !== '');
    return named(files.length > 0 ? files : [t.publish.missingImage], t.publish.missingImageDetail);
  }
  // §5.3, M2-05: the draft was written at an older schema version; the editor updates it first (M2-14).
  if (error.code === DRAFT_OUTDATED) return { label: `${t.publish.invalid} ${t.publish.outdated}`, tone: 'error', detail: t.publish.outdatedDetail };
  if (error.code === SCHEDULE_LATE) return { label: t.publish.schedule.publish.late, tone: 'error', detail: t.publish.schedule.publish.lateDetail };
  if (error.code === 'slug_required') return named([t.editor.slug.label], t.publish.invalidDetail);
  const keys = fieldKeysOf(error);
  const names = keys.map((key) => fieldName(key, labels));
  if (error.code === 'invalid_reference') {
    const refs = refusedReferences(error);
    const lines = refs.map((ref) => referenceLine(ref, labels, titles)).filter((line): line is string => line !== null);
    const detail = refs.some((ref) => ref.kind === 'entry') ? t.publish.reference.detail : keys.length > 0 ? t.publish.invalidDetail : undefined;
    return named(names, detail, lines);
  }
  return named(names, keys.length > 0 ? t.publish.invalidDetail : undefined);
}
