// The per-minute sweep (spec §6.1, §6.3, §7.1, §7.4, §8.4; plan Tasks 21 and 30, decisions 34.2,
// 35, 36.2 and 37.1): picks up whatever the fast path missed, deciding everything from the database.
//
//   0. Building releases older than STALE_RELEASE_SECONDS (a worker killed mid-build) are failed,
//      one alert each (api.worker_fail_stale_releases), so they no longer block their tenant's
//      builds; their requests are in no release, so step 2 builds them once the tenant's next build
//      attempt is due (M3-02).
//   0b. Publications and withdrawals whose set time has come (decision 113.1; api.worker_fire_schedules) each become an
//      ordinary request in the name of the editor who set the time, at most SCHEDULES_PER_SWEEP per
//      sweep, by the database's clock. Just before step 1, which processes them like any other. What is
//      not made in one sweep still waits for the next: nothing is dropped for being late.
//   1. Pending requests (and validating ones whose claim is older than 5 minutes) are processed.
//   1b. The alert of §7.4: one `delivery.withdrawal_unconfirmed` per release and site that has not
//      confirmed a withdrawing release, the tenant's latest, an hour after it
//      (api.worker_unconfirmed_withdrawals), for every active tenant, whether or not step 2 lists it
//      for a housekeeping release. Marked on the delivery before step 2 asks, so it is raised once.
//   2. Every active tenant with committed requests in no release gets a release built, delivered
//      and confirmed on its sites (api.worker_tenants_to_release_v3), unless its latest build failed
//      and the next build attempt is not due yet. So does, where the switch `shared_releases` is on, a
//      tenant with a change to a file's details or to an order (a move of a published entry, §5.1)
//      that no delivered release has read (an automatic release: decision 107; the SHARED_STATE_*
//      numbers below). Where it is off, such a change waits for the tenant's next release: since the
//      cleanup the selection no longer reads moves from the audit log. Only the sweep starts an
//      automatic release, never the fast path. A tenant whose latest delivered release withdrew
//      something (an unpublish, or media the release before it referenced) is listed too, with
//      nothing committed: its build is the housekeeping release (§7.2), so the release before the
//      withdrawal expires in step 5 an hour later even if the tenant never publishes again. The
//      housekeeping release waits while a site's delivery of the withdrawing release is unsettled
//      (its first live check not recorded yet, or a retry scheduled), for at most an hour after
//      that delivery, so step 3's retries of it run (Thread E). When the hour ends with sites still
//      unsettled, the housekeeping release is built anyway; the selection names the sites not alerted
//      yet, which is none once step 1b has run and marked them. A delivered build is followed by at
//      most MAX_FOLLOW_ON_BUILDS more while committed requests remain unreleased and the run has time
//      (followOnBuilds, R13), as on the fast path; a build that did not deliver retries the tenant's
//      deliveries as before.
//   3. Deliveries of each tenant's latest delivered release that still need a notification or a
//      live check, or whose live check missed (not_confirmed, M3-03), are retried when their next
//      attempt is due (api.worker_deliveries_to_retry): the site is notified again and the full
//      live check runs. A release superseded by a newer delivered one is never retried, nor is one
//      that step 2 of this same sweep superseded. Steps 2 and 3 run per tenant, concurrently
//      across tenants: one tenant's build never delays another's retries.
//      W1: a superseded release's withdrawals that a site did not confirm are checked again from
//      the checks its delivery stored (no bundle is read), while the entry's latest committed
//      request is still that unpublish: when their next attempt is due, or once the hour after the
//      release ended unalerted (the alert, once, if they still miss). These run at once, also while
//      the tenant builds: a new release never re-checks them.
//   3b. Entries published before a site was connected, whose own release never reached that site,
//      are live-checked there against the release the site serves, at most ENTRY_CHECKS_PER_SWEEP
//      per sweep, on M3-02's schedule after a miss (entry-checks.ts; nothing is published again).
//      After steps 2 and 3, so it reads the latest release they delivered.
//   3c. The proofs no delivery checks (decision 107; proof-checks.ts): what a release changed without
//      a request, the manually ordered pages, and a second look at what a delivery proved, at most
//      PROOFS_PER_SWEEP per sweep. First, the proofs of a latest release whose opening was lost are
//      opened. In shadow: it resends nothing, alerts nobody and never fails the sweep.
//   4. Originals in media-private with no assets row, older than a day, are removed
//      (api.worker_private_orphans; M3-07).
//   5. Releases older than the previous one, an hour after the newer delivery, are removed from
//      `delivery` with the `media-public` objects no remaining release references, failed builds'
//      objects included (api.worker_claim_release_cleanup_v2; M3-06, §7.2). The hour is read at the
//      options' clock. Where the switch `retention_expiry` is on, by expiry instead (decision 107;
//      retention.ts), which since 2026-12-27 is every tenant. What falls due by that rule is
//      recorded first, for every tenant and once per release, and never fails the sweep.
//   6. Items in the trash past their window (30 days, private.trash_window) are deleted for good,
//      at most TRASH_PURGE_PER_SWEEP per sweep, oldest first, at the options' clock
//      (api.worker_purge_expired; H2, docs-1.0:docs/plans/2026-12-03-trash.md section 5). The database
//      chooses only items it would not refuse (in use, still public, a request in flight), so a
//      blocked item never holds up the rest. A deleted file's original and thumbnail are then
//      objects with no assets row, which step 4 removes once they are a day old (as every file 30
//      days in the trash is; one deleted for good from the trash goes by the next sweep after that).
//   6b. Copies of replaced drafts past their seven days (decision 113.7; §5.5) are deleted, at most
//      REPLACED_DRAFTS_PER_SWEEP per sweep, at the options' clock
//      (api.worker_delete_expired_replaced_drafts). An editor stops seeing one the moment it expires.
//   6c. Who had an entry open (decision 117; §4.3) is deleted once its last sign is five minutes old, by the
//      database's clock (api.worker_delete_stale_presence). It stopped being shown after 90 seconds. So are the lists that limit
//      how many entries an editor may ask that about, once their ten minutes are over
//      (api.worker_delete_ended_presence_windows): they must not become a history of what was opened.
//   6d. Shared previews past their seven days are closed, by the database's clock, and their frozen copies deleted
//      (api.worker_end_shared_previews; §7.5). None opens after them, whether or not this step has run.
//   6e. The photo requests (decision 120; inbox/tend.ts; §5.6), whatever the switch or the tenant's status says: those whose
//      days are over are closed, and places and files that have had their time are settled, by the database's clock
//      (api.worker_tend_photo_requests); files that came and that nobody reported are judged, at most JUDGED_PER_SWEEP per
//      sweep; and every object in `media-inbox` that no reserved or waiting place names is deleted, by the bucket's own list
//      (api.worker_inbox_orphans). Each goes on where another failed.
//   7. Editor mail (decision 113, point 3; mail/due.ts): the mail to an editor whose publish a site has
//      still not confirmed an hour after its commit, the one when the site then confirms it, and another
//      attempt at mails whose sending failed. After the alerts for the steps that failed, so that
//      it holds nothing else back; where its switch (`publish_mail`, `help_request`) is on. It never fails the sweep, and a mail given up on raises its own alert.
//   8. The weekly link check (ST-03; links/link-check.ts): what each tenant's newest release links to is read,
//      and a few addresses that are due are asked. Last of all, since it waits for strangers' servers; where the
//      switch `link_check` is on. It never fails the sweep.
//
// Steps 2 and 3 follow M3-02's schedule, kept by the database: after the n-th failed attempt the
// next is due 2^(n-1) minutes later (1, 2, 4 … minutes), until 24 hours after the first failure;
// then the retries are exhausted and the platform admin is alerted. The sweep reads the schedule
// at the options' clock (`now`, `Date.now` by default), so tests simulate the 24 hours.
//
// A failing step does not stop the next one; the sweep throws at the end if any step failed, so
// the cron route reports it. Before step 7 it raises one alert per failed step
// (`worker.step_failed`, §8.4: worker failures alert the platform admin), with the step, the code of
// its first failure (failure-code.ts; never a message) and an hour bucket of the sweep's clock: the
// email goes out once per step and hour (incidentOf), so a step that fails every minute sends one
// email an hour, not one a minute and not just one ever.
import type { SupabaseClient } from '../../lib/supabase/types';
import { createAdminClient } from '../admin-client';
import { alert } from './alerts';
import { alertIfBuildRetriesExhausted, supabaseReleaseStorage, type RequestAction } from './build-release';
import {
  clockOf,
  confirmRelease,
  confirmWithdrawalRetry,
  deliverTenant,
  followOnBuilds,
  markWithdrawalAlerted,
  type DeliveredRelease,
  type DeliveryOptions,
  type WithdrawalState,
} from './deliver';
import { readBundle, readPrevious } from './bundles';
import { checkEntriesBeforeSite } from './entry-checks';
import { failureCodeOf } from './failure-code';
import { removePrivateOrphans } from './media-orphans';
import { processPendingRequests } from './process-request';
import { checkProofs, openLostProofs } from './proof-checks';
import { clearInbox, judgeUnreported, tendRequests } from '../inbox/tend';
import { checkLinks } from '../links/link-check';
import { sendDueMails } from '../mail/due';
import { isMissingFunction } from './proofs';
import { recordExpiry, removeExpiredReleaseFiles } from './retention';
import { callRpc } from './rpc';

/**
 * A building release older than this is failed by the sweep: the worker's maxDuration (300 s) plus
 * a 120 s margin (decision 37.1). The database function holds the same number.
 */
export const STALE_RELEASE_SECONDS = 420;

/**
 * When an automatic release starts (decision 107, point 10: operational parameters, changed by an
 * ordinary pull request): once the tenant's last change to shared state is this old, or the first
 * one still waiting is this old, and its latest release began at least this long ago. The sweep
 * passes them to the database, which applies them only where the switch `shared_releases` is on.
 */
export const SHARED_STATE_QUIET_SECONDS = 30;
export const SHARED_STATE_MAX_WAIT_SECONDS = 120;
export const SHARED_STATE_MIN_INTERVAL_SECONDS = 60;

type Fired = { request_id: string; tenant_id: string; entry_id: string; action: string; scheduled_for: string; rejected: boolean };

/** Step 0b. Set by somebody who has lost access since, a request is refused as it is made: nobody is there to see it, so the operator is told. */
async function fireSchedules(db: SupabaseClient): Promise<void> {
  const fired = (await callRpc<Fired[] | null>(db, 'worker_fire_schedules', { p_limit: SCHEDULES_PER_SWEEP })) ?? [];
  for (const row of fired) {
    if (row.rejected) await alert('publish_request.schedule_rejected', { tenantId: row.tenant_id, requestId: row.request_id, entryId: row.entry_id, action: row.action, scheduledFor: row.scheduled_for, errors: { code: 'forbidden' } });
  }
}

/** Set times made into requests per sweep at most (step 0b): as many as step 1 takes, so that none is left to age as a request. */
export const SCHEDULES_PER_SWEEP = 10;

/** Trash items purged per sweep at most (step 6); the database allows 1 to 100. */
export const TRASH_PURGE_PER_SWEEP = 50;

/** Expired copies of replaced drafts deleted per sweep at most (step 6b); the database allows 1 to 1000. */
export const REPLACED_DRAFTS_PER_SWEEP = 200;

/** A row of api.worker_purge_expired: an item the sweep tried to delete for good, and the outcome. */
export type PurgedItem = { kind: 'entry' | 'asset'; id: string; tenant_id: string; result: string };

/**
 * Deletes for good the trash items whose window has ended at `now` (step 6), through the same
 * purge as the editor's „Eyða endanlega" with no actor (the audit says system.entry.deleted or
 * system.asset.deleted). Returns the database's rows; a failed call is thrown.
 */
export async function purgeExpiredTrash(db: SupabaseClient, now: string): Promise<PurgedItem[]> {
  return (await callRpc<PurgedItem[] | null>(db, 'worker_purge_expired', { p_now: now, p_limit: TRASH_PURGE_PER_SWEEP })) ?? [];
}

/** A row of api.worker_fail_stale_releases: a release the sweep failed. */
export type StaleRelease = { release_id: string; tenant_id: string; number: number; created_at: string };

/**
 * Fails every building release older than STALE_RELEASE_SECONDS and alerts once per release
 * (`release.stale_failed`), and once more when that failure exhausted the tenant's build retries
 * (`release.retries_exhausted`, M3-02). The database records the failure (`stale_building`),
 * schedules the tenant's next build and audits it; a worker still running that build is refused
 * when it finishes.
 */
export async function failStaleReleases(db: SupabaseClient): Promise<StaleRelease[]> {
  const failed = (await callRpc<StaleRelease[] | null>(db, 'worker_fail_stale_releases', {})) ?? [];
  for (const r of failed) {
    await alert('release.stale_failed', {
      tenantId: r.tenant_id,
      releaseId: r.release_id,
      number: r.number,
      createdAt: r.created_at,
      maxAgeSeconds: STALE_RELEASE_SECONDS,
    });
    await alertIfBuildRetriesExhausted(db, { tenantId: r.tenant_id, releaseId: r.release_id, number: r.number });
  }
  return failed;
}

/**
 * A row of api.worker_deliveries_to_retry. A superseded release's withdrawal check (W1) carries
 * `withdrawal` and no bundle path; a latest release's row has `withdrawal` null.
 */
type RetryRow = {
  release_id: string;
  tenant_id: string;
  tenant_slug: string;
  release_number: number;
  bundle_path: string | null;
  previous_bundle_path: string | null;
  site_id: string;
  notify_status: string;
  notify_attempts: number;
  live_status: string;
  requests: Array<{ id: string; entry_id: string; action: RequestAction; was_delivered: boolean }>;
  notify_release_number?: number;
  withdrawal?: WithdrawalState | null;
};

/** Whether a release group is a superseded release's withdrawal check (W1). */
const isWithdrawalCheck = (group: RetryRow[]): boolean => group[0]?.withdrawal != null;

/**
 * A row of api.worker_tenants_to_release_v3: a tenant to build. The `unconfirmed_*` columns are set
 * when the housekeeping hold ended by its hour with sites whose delivery of the withdrawing release
 * was never settled; otherwise they are null.
 */
export type TenantToRelease = {
  tenant_id: string;
  unconfirmed_release_id: string | null;
  unconfirmed_release_number: number | null;
  unconfirmed_site_ids: string[] | null;
};

/**
 * The tenants to build now (step 2). One selection, with no fallback: a database without it fails the
 * step, as any failure of it does (the cleanup of decisions 107 and 109; its migration goes first).
 */
async function tenantsToRelease(db: SupabaseClient, now: string): Promise<TenantToRelease[]> {
  const rows = await callRpc<TenantToRelease[] | null>(db, 'worker_tenants_to_release_v3', {
    p_now: now,
    p_quiet: `${SHARED_STATE_QUIET_SECONDS} seconds`,
    p_max_wait: `${SHARED_STATE_MAX_WAIT_SECONDS} seconds`,
    p_min_interval: `${SHARED_STATE_MIN_INTERVAL_SECONDS} seconds`,
  });
  return rows ?? [];
}

/**
 * One alert per release and site whose withdrawal the hold ended without confirming (§7.2, §7.4),
 * each marked on its delivery (W1), so neither a later listing (a housekeeping build that fails is
 * listed again on its retry schedule) nor the withdrawal's own retries raise it again. The
 * incident is the release and the site (incidentOf), so the email goes out once even when the mark
 * could not be written. `raised` holds what this sweep raised already (release and site).
 */
export async function alertUnconfirmedWithdrawal(db: SupabaseClient, row: TenantToRelease, options: DeliveryOptions, raised: Set<string> = new Set()): Promise<void> {
  if (!row.unconfirmed_release_id) return;
  for (const siteId of row.unconfirmed_site_ids ?? []) {
    const incident = `${row.unconfirmed_release_id}:${siteId}`;
    if (raised.has(incident)) continue;
    raised.add(incident);
    await alert('delivery.withdrawal_unconfirmed', {
      tenantId: row.tenant_id,
      releaseId: row.unconfirmed_release_id,
      number: row.unconfirmed_release_number,
      siteId,
    });
    await markWithdrawalAlerted(db, row.unconfirmed_release_id, siteId, options);
  }
}

/**
 * Step 1b: raises the alert for every active tenant whose latest delivered release withdrew something
 * that a site has not confirmed an hour later, whatever its switches. It starts no build. A database
 * without the listing (the app deployed before the migration) leaves it to step 2's, as before.
 */
export async function alertUnconfirmedWithdrawals(db: SupabaseClient, options: DeliveryOptions, raised: Set<string>): Promise<void> {
  let rows: TenantToRelease[];
  try {
    rows = (await callRpc<TenantToRelease[] | null>(db, 'worker_unconfirmed_withdrawals', { p_now: clockOf(options) })) ?? [];
  } catch (error) {
    if (!isMissingFunction(error)) throw error;
    console.warn('[cms-worker] sweep: the database has no api.worker_unconfirmed_withdrawals yet');
    return;
  }
  for (const row of rows) await alertUnconfirmedWithdrawal(db, row, options, raised);
}

/** The sweep's steps as `worker.step_failed` names them, with the wording of the log line. */
const STEP_LABELS = {
  stale_releases: 'failing stale releases',
  schedules: 'making the requests whose set time has come',
  pending_requests: 'processing pending requests',
  unconfirmed_withdrawals: 'listing unconfirmed withdrawals',
  tenants_to_release: 'listing tenants to release',
  deliveries_to_retry: 'listing deliveries to retry',
  release: 'a release',
  delivery_retry: 'a delivery retry',
  entry_checks: 'checking entries published before a site was connected',
  private_orphans: 'removing orphaned originals',
  release_cleanup: 'removing expired release files',
  trash_purge: 'deleting expired trash',
  replaced_drafts: 'deleting expired copies of replaced drafts',
  stale_presence: 'deleting stale presence',
  presence_windows: 'deleting the ended windows of presence',
  shared_previews: 'ending shared previews past their seven days',
  photo_requests: 'tending the photo requests and their bucket',
} as const;

export type SweepStep = keyof typeof STEP_LABELS;

/** The hour of the clock (`2026-11-03T12`), the time bucket of a step failure's incident. */
export const hourBucket = (at: string): string => new Date(at).toISOString().slice(0, 13);

export async function runSweep(options: DeliveryOptions = {}): Promise<void> {
  const db = createAdminClient();
  const errors: unknown[] = [];
  /** Failures per step and the code of the first, in the order the steps first failed. */
  const failures = new Map<SweepStep, { count: number; code: string }>();
  const failed = (step: SweepStep) => (error: unknown) => {
    console.error(`[cms-worker] sweep: ${STEP_LABELS[step]} failed`, error);
    errors.push(error);
    const first = failures.get(step);
    failures.set(step, { count: (first?.count ?? 0) + 1, code: first?.code ?? failureCodeOf(error) });
  };

  // 0. Stale building releases, before anything is built.
  await failStaleReleases(db).catch(failed('stale_releases'));

  // 0b. What was set to happen by now, asked for as an editor asks.
  await fireSchedules(db).catch(failed('schedules'));

  // 1. Requests the fast path never processed (or left validating).
  await processPendingRequests().catch(failed('pending_requests'));

  // 1b. Withdrawals unconfirmed after their hour, before anything is built over them.
  const raised = new Set<string>();
  await alertUnconfirmedWithdrawals(db, options, raised).catch(failed('unconfirmed_withdrawals'));

  // 2 and 3. Both selections are read first, at the same clock; then every tenant runs on its own,
  // concurrently: a tenant with no release to build retries its due deliveries at once, so one
  // tenant's build (and its pointer poll, up to 120 s) no longer delays another's retries (Task 29
  // security r1, Minor 1). A tenant with a build waits for it: when it delivered a release, that
  // release superseded the retried one, which is dropped; when the build threw, the retries wait
  // for the next sweep, which reads again what is latest.
  let listed: TenantToRelease[] = [];
  try {
    listed = await tenantsToRelease(db, clockOf(options));
  } catch (error) {
    failed('tenants_to_release')(error);
  }
  let retries = new Map<string, RetryRow[][]>();
  try {
    retries = retriesByTenant((await callRpc<RetryRow[] | null>(db, 'worker_deliveries_to_retry', { p_now: clockOf(options) })) ?? []);
  } catch (error) {
    failed('deliveries_to_retry')(error);
  }
  const building = new Set(listed.map((t) => t.tenant_id));
  const ofTenant = (tenantId: string, withdrawals: boolean) => (retries.get(tenantId) ?? []).filter((g) => isWithdrawalCheck(g) === withdrawals);
  await Promise.all([
    ...listed.map(async (row) => {
      const tenantId = row.tenant_id;
      // alert() and the mark never reject.
      await alertUnconfirmedWithdrawal(db, row, options, raised);
      let result: Awaited<ReturnType<typeof deliverTenant>>;
      try {
        result = await deliverTenant(tenantId, { ...options, db });
      } catch (error) {
        failed('release')(error);
        return;
      }
      if (result.status === 'delivered') {
        // R13: what was committed while it built (never throws).
        await followOnBuilds(db, tenantId, result, options);
        return;
      }
      await retryReleases(db, ofTenant(tenantId, false), options, failed);
    }),
    // W1: withdrawal checks of superseded releases do not wait for the build.
    ...listed.map((row) => retryReleases(db, ofTenant(row.tenant_id, true), options, failed)),
    ...[...retries].filter(([tenantId]) => !building.has(tenantId)).map(([, groups]) => retryReleases(db, groups, options, failed)),
  ]);

  // 3b. Entries published before a site was connected.
  await checkEntriesBeforeSite(db, options).catch(failed('entry_checks'));

  // 3c. Proofs that were never opened, then what no delivery checks. Neither throws: in shadow,
  // nothing here is a failed step.
  await openLostProofs(db, options);
  await checkProofs(db, options);

  // 4. Orphaned private originals.
  await removePrivateOrphans(db).catch(failed('private_orphans'));

  // 5. Expired releases and the public media only they referenced; first, what falls due by expiry is recorded.
  await recordExpiry(db, clockOf(options));
  await removeExpiredReleaseFiles(db, { now: () => new Date(clockOf(options)) }).catch(failed('release_cleanup'));

  // 6. The trash past its window.
  await purgeExpiredTrash(db, clockOf(options)).catch(failed('trash_purge'));

  // 6b. The copies of replaced drafts past their seven days.
  await callRpc(db, 'worker_delete_expired_replaced_drafts', { p_now: clockOf(options), p_limit: REPLACED_DRAFTS_PER_SWEEP }).catch(failed('replaced_drafts'));

  // 6c. Presence nobody is behind any more.
  await callRpc(db, 'worker_delete_stale_presence', {}).catch(failed('stale_presence'));
  await callRpc(db, 'worker_delete_ended_presence_windows', {}).catch(failed('presence_windows'));

  // 6d. Shared previews past their seven days.
  await callRpc(db, 'worker_end_shared_previews', {}).catch(failed('shared_previews'));

  // 6e. The photo requests, and the bucket of what was sent.
  await tendRequests(db).catch(failed('photo_requests'));
  await judgeUnreported(db, { runDeadline: options.runDeadline }).catch(failed('photo_requests'));
  await clearInbox(db).catch(failed('photo_requests'));

  // One alert per failed step; alert() never rejects. Platform alerts: no tenant. Before the mail, which
  // can take what is left of the run.
  const bucket = hourBucket(clockOf(options));
  for (const [step, { count, code }] of failures) await alert('worker.step_failed', { step, code, failures: count, bucket });

  // 7. Editor mail. It never throws: nothing here is a failed step.
  await sendDueMails(db, { now: options.now, runDeadline: options.runDeadline });

  // 8. The links in what is published. It never throws either.
  await checkLinks(db, { now: options.now, runDeadline: options.runDeadline });

  if (errors.length > 0) throw new AggregateError(errors, `sweep: ${errors.length} step(s) failed`);
}

/** The rows to retry, by tenant and then by release (in the order the database lists them). */
function retriesByTenant(rows: RetryRow[]): Map<string, RetryRow[][]> {
  const byRelease = new Map<string, RetryRow[]>();
  for (const row of rows) byRelease.set(row.release_id, [...(byRelease.get(row.release_id) ?? []), row]);
  const byTenant = new Map<string, RetryRow[][]>();
  for (const group of byRelease.values()) {
    const tenantId = group[0]!.tenant_id;
    byTenant.set(tenantId, [...(byTenant.get(tenantId) ?? []), group]);
  }
  return byTenant;
}

/** One retry per release group, concurrently; each failure is reported, none stops the others. */
async function retryReleases(
  db: SupabaseClient,
  groups: RetryRow[][],
  options: DeliveryOptions,
  failed: (step: SweepStep) => (error: unknown) => void,
): Promise<void> {
  const results = await Promise.allSettled(groups.map((group) => retryRelease(db, group, options)));
  for (const r of results) if (r.status === 'rejected') failed('delivery_retry')(r.reason);
}

async function retryRelease(db: SupabaseClient, rows: RetryRow[], options: DeliveryOptions): Promise<void> {
  const first = rows[0]!;
  if (isWithdrawalCheck(rows)) {
    // W1: the stored checks only; the release's bundles may be gone.
    await confirmWithdrawalRetry(
      db,
      { tenantId: first.tenant_id, tenantSlug: first.tenant_slug, releaseId: first.release_id, number: first.release_number, notifyRelease: first.notify_release_number ?? first.release_number },
      new Map(rows.map((row) => [row.site_id, row.withdrawal!])),
      options,
    );
    return;
  }
  if (first.bundle_path === null) throw new Error(`release ${first.release_number} of ${first.tenant_slug}: no bundle to retry`);
  const storage = supabaseReleaseStorage(db);
  const bundle = await readBundle(storage, first.bundle_path, first.tenant_slug, first.release_number);
  const { previous, stored } = await readPrevious(db, storage, first.release_id, first.previous_bundle_path, first.tenant_slug);
  const release: DeliveredRelease = {
    tenantId: first.tenant_id,
    tenantSlug: first.tenant_slug,
    releaseId: first.release_id,
    number: first.release_number,
    bundle,
    previousBundle: previous,
    ...(stored ? { storedWithdrawals: stored } : {}),
    requests: first.requests.map((r) => ({ id: r.id, entryId: r.entry_id, action: r.action, wasDelivered: r.was_delivered })),
  };
  // Only the sites listed for retry (one deactivated since is skipped).
  await confirmRelease(db, release, options, new Set(rows.map((row) => row.site_id)));
}
