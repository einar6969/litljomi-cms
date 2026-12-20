// Worker step 3: deliver a release to the tenant's sites (spec §7.1, §7.3, §7.4; plan Task 21,
// decisions 10 and 35). After a delivered build, each active site is notified (signed webhook)
// and the result recorded; then every request linked to the release is live-checked against that
// site and the site's live status recorded: 'ok' only when every check passed, 'not_confirmed'
// otherwise, with the failures in last_error. A failed notification leaves the live status
// pending, for the sweep to retry on the database's schedule (M3-02: exponential backoff for up to
// 24 hours from the delivery's first failure; the platform admin is alerted when it runs out).
// A not_confirmed delivery is retried on the same schedule (M3-03): the sweep notifies the site
// again and runs the full live check, until it passes, a newer release supersedes it, or the 24
// hours run out (then the alert, and the editor sees "delivery failed").
// W1: a delivery that missed also stores, in last_error, the withdrawal checks the site has not
// confirmed (computed now, while this release's bundle and the one before exist) and those it
// confirmed. Once a newer release supersedes the release, the sweep keeps running only those
// stored checks on the same schedule (confirmWithdrawals), telling the site about the latest
// release, until they pass, the entry is published again or the 24 hours run out; when the hour
// after the release ends unconfirmed, `delivery.withdrawal_unconfirmed` is raised once per release
// and site (migration 20261104180000_withdrawal_confirmation).
// Before a fresh delivery notifies any site, the worker waits, within a bound, until the pointer's
// public URL serves the release (decision 49.1), and stores how long that took on the release
// (M3-08: the pointer lag, a measured limitation).
// M5-01: a release's withdrawal state is stored on each delivery before that wait, so a run killed
// during the poll or the live window leaves a row the sweep retries and alerts on.
// What each entry is checked by is decided in live-targets.ts, shared with the release build (A7).
// Decision 107: once a site's outcome is recorded, a proof is opened for every entry the release
// changed, and what the live check found for the requests' own entries is recorded there too
// (proofs.ts). In shadow: nothing here waits for it but the run's end, and nothing reads it.
import type { LiveCheck } from '@litljomi/cms-schema';
import type { Bundle } from '@litljomi/cms-sdk';
import { getModule } from '@/modules/registry';
import { supabaseUrl } from '../../lib/supabase/env';
import type { SupabaseClient } from '../../lib/supabase/types';
import { createAdminClient } from '../admin-client';
import { alert } from './alerts';
import { buildRelease, type BuildOptions, type BuildResult, type LinkedRequest } from './build-release';
import type { StoredWithdrawals } from './bundles';
import { DEFAULT_TIMEOUT_MS, RESEND_INTERVAL_MS, createPageFetcher, runLiveChecks, type LiveCheckFailure } from './live-check';
import { liveTargets, type LiveTarget, type PreviousRelease } from './live-targets';
import { notifySite } from './notify';
import { ORIGIN_WAIT_MAX_MS, pointerWaitEnd, waitForOriginPointer, waitForPublicPointer, type OriginWaitResult, type PointerSeams, type PointerWaitResult } from './pointer-fresh';
import { publicMediaUrl } from './projection-context';
import { isMissingFunction, openProofs, proveAgain, recordDeliveryProofs, type DeliveryOutcome } from './proofs';
import { callRpc } from './rpc';

export { liveTargets, manualTypes, releaseView, type LiveTarget } from './live-targets';

/**
 * Phase 1b (docs-1.0:docs/plans/2026-12-03-publish-latency.md §4.6): on a fresh delivery whose origin pointer
 * named the release, each site gets up to this many resends, RESEND_INTERVAL_MS apart, while a page
 * still misses (a retry keeps decision 48.1's single resend).
 */
export const FRESH_MAX_RESENDS = 3;

/** At most this many live-check failures are stored in last_error. */
const MAX_STORED_FAILURES = 50;

/**
 * Poll and timeout of the live checks (§7.4 defaults when absent); injectable for tests.
 * `runDeadline` is when the run must be finished (epoch ms), which bounds the pointer poll; the
 * worker's jobs set it (pipeline.ts), and without it the poll has only its own cap. `pointer`
 * replaces the poll's fetch, clock and pause in tests. `now` is the clock (epoch ms) the retry
 * schedule is kept and read by (M3-02): passed to the database as `p_now`, so tests simulate the
 * 24 hours instead of waiting; `Date.now` when absent.
 */
export type DeliveryOptions = {
  pollMs?: number;
  timeoutMs?: number;
  runDeadline?: number;
  pointer?: PointerSeams;
  /** Replaces the origin wait's fetch, clock and pause in tests (Phase 1b). */
  origin?: PointerSeams;
  /** The interval between resends on an origin-first delivery (default RESEND_INTERVAL_MS); for tests. */
  resendIntervalMs?: number;
  now?: () => number;
};

/** The clock of `options` as the database's `p_now` (an ISO timestamp). */
export const clockOf = (options: Pick<DeliveryOptions, 'now'>): string => new Date((options.now ?? Date.now)()).toISOString();

/** An active site as api.worker_sites returns it. */
export type WorkerSite = { id: string; base_url: string; revalidate_url: string; webhook_secrets: string[] };

/** A delivered release and what its live checks need. */
export type DeliveredRelease = {
  tenantId: string;
  tenantSlug: string;
  releaseId: string;
  number: number;
  bundle: Bundle;
  previousBundle: PreviousRelease | null;
  /** On a retry whose previous release is `gone`: what each site's delivery stored of the withdrawals (bundles.ts). */
  storedWithdrawals?: ReadonlyMap<string, StoredWithdrawals>;
  requests: LinkedRequest[];
  /** When the pointer was written (epoch ms), for the live check's resend; absent on a retry (decision 48). */
  pointerWrittenAt?: number;
  /** The build wrote the pointer's user metadata (Phase 1a), so the origin route can be waited for; absent on a retry. */
  pointerMetadata?: true;
  /**
   * The origin wait, already started when the pointer was uploaded (Phase 5, P2: beside the build's
   * read-back and `finish`); absent when it was not, and `confirmRelease` starts it itself.
   */
  originWait?: Promise<OriginWaitResult | null>;
  /** Opens the release's proofs (decision 107), once however often it is called; never rejects. Absent on a retry. */
  openProofs?: () => Promise<void>;
};

/**
 * A withdrawal check as a delivery stores it (W1): enough to run it again without any bundle.
 * `unchecked`: no record to check it by (`withdrawal_unchecked`), so it can never pass. `ownPath`
 * is null for an entry with no page of its own (A7); rows stored before it hold '' there, which
 * no check path equals, so they read the same.
 */
export type StoredWithdrawal = { entryId: string; requestIds: string[]; checks: LiveCheck[]; ownPath: string | null; unchecked?: true };

/**
 * A site's withdrawal state for a superseded release, as api.worker_deliveries_to_retry gives it
 * (W1): the stored checks still to confirm (only entries whose latest committed request is still
 * the release's unpublish), the entries already confirmed, whether anything else in the release was
 * unconfirmed on the site, whether the alert was raised, whether the hour after the release ended,
 * and whether the 24 hours since the state was first stored did (M5-01).
 */
export type WithdrawalState = { pending: StoredWithdrawal[]; withdrawn: string[]; others: boolean; alerted: boolean; hourOver: boolean; expired: boolean };

/** A superseded release whose withdrawals are checked again (W1); `notifyRelease` is the tenant's latest delivered release. */
export type WithdrawalRelease = { tenantId: string; tenantSlug: string; releaseId: string; number: number; notifyRelease: number };

const stored = (t: LiveTarget): StoredWithdrawal => ({
  entryId: t.entryId,
  requestIds: t.requestIds,
  checks: t.checks,
  ownPath: t.ownPath,
  ...(t.failure !== null ? { unchecked: true as const } : {}),
});

/**
 * A withdrawal nothing here can check (the previous release is gone) as its site's own delivery
 * stored it: by the checks made then, or as confirmed, when the site was shown without it. One that
 * was stored `unchecked`, or not at all, stays a failure: never confirmed with nothing checked.
 */
function fromStored(t: LiveTarget, state: StoredWithdrawals | undefined): LiveTarget {
  if (t.failure !== 'withdrawal_unchecked' || !state) return t;
  if (state.withdrawn.includes(t.entryId)) return { ...t, failure: null };
  const w = state.withdrawals.find((s) => s.entryId === t.entryId);
  if (!w || w.unchecked) return t;
  return { ...t, failure: null, checks: w.checks, ownPath: w.ownPath, ...(w.checks.length === 0 ? { nothingChecked: true as const } : {}) };
}

/** Whether a target keeps its delivery from settling on withdrawal checks alone: not a withdrawal, or one nothing can prove. */
const beyondWithdrawalChecks = (t: LiveTarget): boolean => !t.withdrawal || t.failure !== null;

/** W1: the withdrawal state of a delivery that confirmed nothing yet; null when the release withdraws nothing it can check. */
function unconfirmedState(targets: LiveTarget[]): { withdrawals: StoredWithdrawal[]; withdrawals_others: boolean } | null {
  const withdrawals = targets.filter((t) => t.withdrawal);
  return withdrawals.length > 0 ? { withdrawals: withdrawals.map(stored), withdrawals_others: targets.some(beyondWithdrawalChecks) } : null;
}

// Runs `fn` at most once per run: `done` is set before the call, so a resend that throws is not
// repeated (theoretical here, since `notifySite` never throws). Shared with entry-checks.ts.
export const once = (fn: () => Promise<unknown>) => bounded(fn, 1);

/**
 * Runs `fn` at most `max` times, a call within `intervalMs` of the previous one doing nothing (Phase
 * 1b: the resends of one site and delivery, shared by its targets' live checks). The count is taken
 * before the call, so a call that throws is not repeated at once.
 */
export const bounded = <A extends unknown[]>(fn: (...args: A) => Promise<unknown>, max: number, intervalMs = 0) => {
  let calls = 0;
  let last = -Infinity;
  return async (...args: A): Promise<void> => {
    if (calls >= max || Date.now() - last < intervalMs) return;
    calls++;
    last = Date.now();
    await fn(...args);
  };
};

/** A row of api.worker_record_delivery: the delivery's schedule after the call (M3-02). */
export type RecordedDelivery = { notify_attempts: number; next_attempt_at: string | null; retries_exhausted: boolean };

/**
 * Records on site_deliveries at the options' clock and returns the delivery's schedule; a failure
 * is logged, not thrown, and gives null (the row is unchanged, so the sweep retries what is left).
 */
async function record(
  db: SupabaseClient,
  releaseId: string,
  siteId: string,
  notify: string | null,
  live: string | null,
  error: unknown,
  options: DeliveryOptions,
): Promise<RecordedDelivery | null> {
  try {
    const rows = await callRpc<RecordedDelivery[] | null>(db, 'worker_record_delivery', {
      p_release_id: releaseId,
      p_site_id: siteId,
      p_notify_status: notify,
      p_live_status: live,
      p_error: error ?? null,
      p_now: clockOf(options),
    });
    return rows?.[0] ?? null;
  } catch (e) {
    console.error(`[cms-worker] delivery of release ${releaseId} to site ${siteId} could not be recorded`, e);
    return null;
  }
}

export type SiteOutcome = 'ok' | 'not_confirmed' | 'notify_failed';

/**
 * Notifies one site and records it; when the notification succeeded, live-checks every target and
 * records the live status (notify status null then). A failed notification and a missed live check
 * (not_confirmed, M3-03) are scheduled by the database (M3-02); when the record says the retries
 * are exhausted (24 hours since the delivery's first failure), the platform admin is alerted
 * (§7.4), once: an exhausted delivery is never selected for a retry again.
 */
export async function confirmSite(
  db: SupabaseClient,
  release: DeliveredRelease,
  site: WorkerSite,
  targets: LiveTarget[],
  options: DeliveryOptions,
  /**
   * Phase 1b: set on a fresh delivery whose origin pointer already named the release. The site is
   * notified at once; one that does not answer `pointer: "origin"` (it reads the CDN pointer) then
   * waits for `cdn()` (the public pointer poll, decision 49.1, started by the first such site:
   * Phase 4) and is notified again before its live check. Up to FRESH_MAX_RESENDS resends either
   * way. Absent: today's single path.
   */
  originFirst?: { cdn: () => Promise<void> },
): Promise<SiteOutcome> {
  const payload = { tenant: release.tenantSlug, release: release.number };
  // W1: the withdrawals this release can check, stored on a delivery that does not confirm them.
  const withdrawals = targets.filter((t) => t.withdrawal);
  const notifyStarted = Date.now();
  const notified = await notifySite(site, payload);
  const notifyMs = Date.now() - notifyStarted;
  if (!notified.ok) {
    const error = notifyError(site, notified.status);
    const state = unconfirmedState(targets);
    const recorded = await record(db, release.releaseId, site.id, 'failed', null, { ...error, ...state }, options);
    if (recorded?.retries_exhausted) {
      await alert('delivery.retries_exhausted', {
        tenantId: release.tenantId,
        releaseId: release.releaseId,
        number: release.number,
        siteId: site.id,
        attempts: recorded.notify_attempts,
        ...error,
      });
    }
    return 'notify_failed';
  }
  await record(db, release.releaseId, site.id, 'ok', null, null, options);

  const log = { tenant: release.tenantSlug, release: release.number, siteId: site.id };
  // Every webhook after the first goes through one bound per site and delivery (§4.6): at most
  // FRESH_MAX_RESENDS on an origin-first delivery, RESEND_INTERVAL_MS apart (one otherwise, decision
  // 48.1), whichever entry's page missed first, logged with the time since the pointer was written
  // (decision 49.1). The line is written in a finally, so that a send that throws is logged too.
  const maxSends = originFirst ? FRESH_MAX_RESENDS : 1;
  let lastSentAt: number | undefined;
  const send = bounded(
    async (label: 'resend' | 'renotify') => {
      let ok = false;
      try {
        ok = (await notifySite(site, payload)).ok;
      } finally {
        lastSentAt = Date.now();
        console.info(`[cms-worker] ${label}`, {
          ...log,
          ...(release.pointerWrittenAt !== undefined ? { msSincePointerWrite: Date.now() - release.pointerWrittenAt } : {}),
          ok,
        });
      }
    },
    maxSends,
    maxSends > 1 ? (options.resendIntervalMs ?? RESEND_INTERVAL_MS) : 0,
  );
  const resend = () => send('resend');
  // Phase 1b: a site reading the CDN pointer, notified before the CDN served the release, waits for
  // it and is notified again (its first regeneration may have read the old pointer). That send is
  // the first of its FRESH_MAX_RESENDS, and the live check's interval and settle run from it.
  const legacyAfterOrigin = originFirst !== undefined && notified.pointer !== 'origin';
  if (legacyAfterOrigin) {
    await originFirst.cdn();
    await send('renotify');
  }
  // Phase 0: the notification's and the live check's durations, and the time since the pointer
  // write when the check settled, on the live check's line.
  const checkStarted = Date.now();
  const durations = () => ({
    ...(originFirst ? { pointer: notified.pointer } : {}),
    notifyMs,
    checkMs: Date.now() - checkStarted,
    ...(release.pointerWrittenAt !== undefined ? { msSincePointerWrite: Date.now() - release.pointerWrittenAt } : {}),
  });
  // One fetcher per site and delivery, created after the notification: the targets share identical
  // page fetches and at most MAX_CONCURRENT_FETCHES run at a time against the site.
  const fetchPage = createPageFetcher();
  const failures: Array<LiveCheckFailure & { entryId: string }> = [];
  const outcomes: DeliveryOutcome[] = [];
  const prove = async () => {
    await release.openProofs?.();
    await recordDeliveryProofs(db, { releaseId: release.releaseId, tenantSlug: release.tenantSlug, number: release.number, siteId: site.id, at: clockOf(options) }, outcomes.sort(byEntry));
  };
  await Promise.all(
    targets.map(async (t) => {
      if (t.failure !== null) {
        failures.push({ entryId: t.entryId, path: t.ownPath ?? '', reason: t.failure });
        outcomes.push({ entryId: t.entryId, contentHash: t.contentHash, outcome: 'missed', error: { code: t.failure } });
        return;
      }
      const result = await runLiveChecks({
        baseUrl: site.base_url,
        checks: t.checks,
        ownPath: t.ownPath,
        entry: { id: t.entryId, contentHash: t.contentHash },
        mediaUrls: t.mediaUrls,
        resend,
        // The renotify used one of the site's sends; the bound above holds across its targets.
        maxResends: legacyAfterOrigin ? maxSends - 1 : maxSends,
        ...(legacyAfterOrigin && lastSentAt !== undefined ? { lastSentAt } : {}),
        ...(options.resendIntervalMs !== undefined ? { resendIntervalMs: options.resendIntervalMs } : {}),
        // A site reading the origin pointer never regenerates from an old CDN pointer: no waiting
        // past the pointer's max-age before its first resend (decision 48 applies to the CDN only).
        pointerWrittenAt: originFirst && !legacyAfterOrigin ? undefined : release.pointerWrittenAt,
        fetchPage,
        pollMs: options.pollMs,
        timeoutMs: options.timeoutMs,
      });
      for (const f of result.failures) failures.push({ entryId: t.entryId, ...f });
      const missed = result.failures.length > 0;
      outcomes.push({
        entryId: t.entryId,
        contentHash: t.contentHash,
        outcome: missed ? 'missed' : t.nothingChecked ? 'nothing_checked' : 'confirmed',
        error: missed ? missError(result.failures) : null,
      });
    }),
  );
  // The targets settle in any order; sorted by entry (stable, so each entry's failures keep their
  // check order), last_error is the same for the same misses (Task 21 quality r1, Minor 6).
  failures.sort(byEntry);
  if (failures.length === 0) {
    await record(db, release.releaseId, site.id, null, 'ok', null, options);
    console.info('[cms-worker] live check', { ...log, status: 'ok', failures: 0, ...durations() });
    await prove();
    return 'ok';
  }
  const missed = new Set(failures.map((f) => f.entryId));
  const state =
    withdrawals.length > 0
      ? {
          withdrawals: withdrawals.filter((t) => missed.has(t.entryId)).map(stored),
          withdrawn: withdrawals.filter((t) => !missed.has(t.entryId)).map((t) => t.entryId),
          withdrawals_others: targets.some((t) => beyondWithdrawalChecks(t) && missed.has(t.entryId)),
        }
      : {};
  const recorded = await record(db, release.releaseId, site.id, null, 'not_confirmed', { ...missError(failures), ...state }, options);
  console.info('[cms-worker] live check', { ...log, status: 'not_confirmed', failures: failures.length, ...durations() });
  // M3-03: the miss is retried on the delivery's schedule; when the 24 hours have run out, the
  // platform admin is alerted, once (an exhausted delivery is never selected again).
  if (recorded?.retries_exhausted) {
    await alert('delivery.retries_exhausted', {
      tenantId: release.tenantId,
      releaseId: release.releaseId,
      number: release.number,
      siteId: site.id,
      attempts: recorded.notify_attempts,
      code: 'live_not_confirmed',
      failures: failures.length,
    });
  }
  await prove();
  return 'not_confirmed';
}

const byEntry = (a: { entryId: string }, b: { entryId: string }) => (a.entryId < b.entryId ? -1 : a.entryId > b.entryId ? 1 : 0);

/** The error of a failed notification: no secret to sign with, or the site's answer. */
const notifyError = (site: WorkerSite, status: number) => ({ code: site.webhook_secrets.some((s) => s !== '') ? 'notify_failed' : 'no_webhook_secret', status });

/** The error of a missed live check: at most MAX_STORED_FAILURES failures, with the count of the rest. */
const missError = (failures: unknown[]) => ({
  code: 'live_not_confirmed',
  failures: failures.slice(0, MAX_STORED_FAILURES),
  ...(failures.length > MAX_STORED_FAILURES ? { more: failures.length - MAX_STORED_FAILURES } : {}),
});

/**
 * Marks on a delivery that `delivery.withdrawal_unconfirmed` was raised for it (W1), also on a site
 * with no record of the release (api.worker_mark_withdrawal_alerted). A database without that function
 * is given a record with neither status, which only merges into an existing delivery. Never throws.
 */
export async function markWithdrawalAlerted(db: SupabaseClient, releaseId: string, siteId: string, options: DeliveryOptions): Promise<void> {
  try {
    await callRpc<boolean>(db, 'worker_mark_withdrawal_alerted', { p_release_id: releaseId, p_site_id: siteId, p_now: clockOf(options) });
  } catch (error) {
    if (isMissingFunction(error)) await record(db, releaseId, siteId, null, null, { withdrawal_alerted: clockOf(options) }, options);
    else console.error(`[cms-worker] the withdrawal alert of release ${releaseId} on site ${siteId} could not be marked`, error);
  }
}

/**
 * Checks again, on one site, the withdrawals of a superseded release that the site has not
 * confirmed (W1), from the checks its delivery stored: no bundle is read, so retention may have
 * removed them. The site is notified with the tenant's latest delivered release (`notifyRelease`):
 * the webhook only makes the site revalidate, so it never changes the live release, and it never
 * names a release older than the one the site serves. Then each stored check runs; an entry whose
 * checks all pass is confirmed (`withdrawn`), the others stay pending. Recorded on the release's own
 * delivery to the site, on M3-02's schedule:
 *
 * - every withdrawal confirmed and nothing else unconfirmed: live ok (the editor sees "Tekið af vef");
 * - every withdrawal confirmed but a publish of the release unconfirmed: not_confirmed with nothing
 *   left to check (the publish is never claimed live without its own check);
 * - otherwise not_confirmed, the misses pending.
 *
 * `delivery.withdrawal_unconfirmed` is raised once per release and site: on a miss (or a failed
 * notification) after the hour following the release, marked on the delivery in the same record, or
 * when the retries run out, unless it was raised already. Never `delivery.retries_exhausted`: the
 * incident is the withdrawal.
 *
 * M5-01: a stored withdrawal with no checks always misses; the database stops listing it once the
 * alert is marked. Once `expired`, runs were killed for 24 hours with no miss recorded, so the
 * delivery ends here, with the alert first, and no notification or check that a kill could stop.
 */
export async function confirmWithdrawals(
  db: SupabaseClient,
  release: WithdrawalRelease,
  site: WorkerSite,
  state: WithdrawalState,
  options: DeliveryOptions,
): Promise<SiteOutcome> {
  const payload = { tenant: release.tenantSlug, release: release.notifyRelease };
  const raiseNow = !state.alerted && state.hourOver;
  const marker = raiseNow ? { withdrawal_alerted: clockOf(options) } : {};
  const raise = async (recorded: RecordedDelivery | null) => {
    if (raiseNow || (!state.alerted && recorded?.retries_exhausted)) {
      await alert('delivery.withdrawal_unconfirmed', { tenantId: release.tenantId, releaseId: release.releaseId, number: release.number, siteId: site.id });
    }
  };
  const log = { tenant: release.tenantSlug, release: release.number, siteId: site.id, notified: release.notifyRelease };

  if (state.expired) {
    await raise(null);
    await record(db, release.releaseId, site.id, null, 'not_confirmed', { ...missError([]), withdrawals: state.pending, ...marker }, options);
    return 'not_confirmed';
  }

  const notified = await notifySite(site, payload);
  if (!notified.ok) {
    // `withdrawals` restated: entries published again since are no longer stored.
    const recorded = await record(db, release.releaseId, site.id, 'failed', null, { ...notifyError(site, notified.status), withdrawals: state.pending, ...marker }, options);
    await raise(recorded);
    return 'notify_failed';
  }
  await record(db, release.releaseId, site.id, 'ok', null, null, options);

  const resend = once(async () => {
    let ok = false;
    try {
      ok = (await notifySite(site, payload)).ok;
    } finally {
      console.info('[cms-worker] resend', { ...log, ok });
    }
  });
  const fetchPage = createPageFetcher();
  const failures: Array<LiveCheckFailure & { entryId: string }> = [];
  const missed = new Set<string>();
  await Promise.all(
    state.pending.map(async (w) => {
      if (w.unchecked) {
        missed.add(w.entryId);
        failures.push({ entryId: w.entryId, path: w.ownPath ?? '', reason: 'withdrawal_unchecked' });
        return;
      }
      const result = await runLiveChecks({
        baseUrl: site.base_url,
        checks: w.checks,
        ownPath: w.ownPath,
        entry: { id: w.entryId, contentHash: null },
        mediaUrls: [],
        resend,
        fetchPage,
        pollMs: options.pollMs,
        timeoutMs: options.timeoutMs,
      });
      if (result.failures.length > 0) missed.add(w.entryId);
      for (const f of result.failures) failures.push({ entryId: w.entryId, ...f });
    }),
  );
  failures.sort(byEntry);
  const still = state.pending.filter((w) => missed.has(w.entryId));
  const withdrawn = [...new Set([...state.withdrawn, ...state.pending.filter((w) => !missed.has(w.entryId)).map((w) => w.entryId)])];
  console.info('[cms-worker] withdrawal check', { ...log, pending: still.length, confirmed: state.pending.length - still.length });
  if (still.length === 0 && !state.others) {
    await record(db, release.releaseId, site.id, null, 'ok', null, options);
    return 'ok';
  }
  const error = { ...missError(failures), withdrawals: still, withdrawn, ...(still.length > 0 ? marker : {}) };
  const recorded = await record(db, release.releaseId, site.id, null, 'not_confirmed', error, options);
  if (still.length > 0) await raise(recorded);
  return 'not_confirmed';
}

/**
 * Checks again a superseded release's unconfirmed withdrawals on the sites `states` names (W1),
 * concurrently; a site deactivated since it was listed is skipped. Every site settles before this
 * returns; the errors are thrown together as an AggregateError.
 */
export async function confirmWithdrawalRetry(
  db: SupabaseClient,
  release: WithdrawalRelease,
  states: ReadonlyMap<string, WithdrawalState>,
  options: DeliveryOptions,
): Promise<void> {
  const active = (await callRpc<WorkerSite[] | null>(db, 'worker_sites', { p_tenant_id: release.tenantId })) ?? [];
  const results = await Promise.allSettled(
    active.flatMap((site) => {
      const state = states.get(site.id);
      return state ? [confirmWithdrawals(db, release, site, state, options)] : [];
    }),
  );
  const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
  if (errors.length > 0) throw new AggregateError(errors, `release ${release.number}: ${errors.length} withdrawal check(s) failed`);
}

/** The public media URL prefix of this project (`…/media-public/`). */
export function mediaPrefix(): string {
  return publicMediaUrl(supabaseUrl(), '');
}

/**
 * Notifies and live-checks the tenant's active sites for a delivered release, concurrently: the
 * fast path confirms every active site; the sweep's retry passes `retry`, the ids of the sites to
 * confirm, and a site deactivated since it was listed is skipped. A fresh
 * delivery (one with `pointerWrittenAt`; the retry has none) first waits, within its bound, until
 * the uncached origin route serves the pointer. When it does, every site is notified at once, and
 * the pointer's public (CDN) URL is polled only if some site answers that it reads that URL (a
 * legacy SDK): that poll runs once for all such sites, which are notified again once it ends. When
 * the origin route does not serve the release in time, or the pointer has no metadata, the delivery
 * waits for the public URL first, once for all its sites, until it serves the release or the bound
 * runs out (decision 49.1), then notifies either way: when the CDN still serves the old pointer,
 * the live check reports it. The pointer lag is recorded only when the public URL was polled. The
 * release's withdrawal state is stored on each site's delivery before any of that (M5-01). Every
 * site's confirmation settles before this returns; one site's error does not stop the others, and
 * the errors are thrown together as an AggregateError. A retry whose previous release is gone checks
 * each site's withdrawals as its own delivery stored them (`storedWithdrawals`).
 */
export async function confirmRelease(
  db: SupabaseClient,
  release: DeliveredRelease,
  options: DeliveryOptions,
  retry?: ReadonlySet<string>,
): Promise<void> {
  const module = getModule(release.tenantSlug);
  if (!module) throw new Error(`no module for tenant ${release.tenantSlug}`);
  const all = liveTargets(module, release, mediaPrefix());
  const targetsOf = (site: WorkerSite) => (release.storedWithdrawals ? all.map((t) => fromStored(t, release.storedWithdrawals!.get(site.id))) : all);
  const active = (await callRpc<WorkerSite[] | null>(db, 'worker_sites', { p_tenant_id: release.tenantId })) ?? [];
  const sites = retry ? active.filter((site) => retry.has(site.id)) : active;
  // M5-01: before anything that can outlast the run. A notify status of 'pending' stores the state
  // and leaves a delivery with a record of its own as it is (a retry comes here too).
  await Promise.all(
    sites.map(async (site) => {
      const state = unconfirmedState(targetsOf(site));
      if (state) await record(db, release.releaseId, site.id, 'pending', null, state, options);
    }),
  );
  let results: PromiseSettledResult<SiteOutcome>[];
  if (release.pointerWrittenAt === undefined || sites.length === 0) {
    // A retry (decision 48): no pointer wait, as before.
    results = await Promise.allSettled(sites.map((site) => confirmSite(db, release, site, targetsOf(site), options)));
  } else {
    // Phase 1b (docs-1.0:docs/plans/2026-12-03-publish-latency.md §4.5): when the origin route names the
    // release, every site is notified now and branches on its answer; otherwise every site waits for
    // the public (CDN) pointer first, as before. Phase 4 (§10): that CDN poll runs only when a site
    // needs it (no origin route, or a site that reads the CDN pointer: an older SDK, a site rolled
    // back), started once and shared, and always awaited before the run ends; its lag is then
    // recorded (M3-08). When every site answers "origin" it never starts, and the release keeps no
    // pointer lag (null: not measured).
    const written = release.pointerWrittenAt;
    const cdn: { poll: Promise<void> | null } = { poll: null };
    const cdnPoll = (): Promise<void> => {
      if (cdn.poll === null) {
        cdn.poll = awaitPublicPointer(db, release, written, options);
        // Awaited before this returns; this only keeps a rejection (a killed run) from counting as
        // unhandled while other sites are still being confirmed.
        cdn.poll.catch(() => {});
      }
      return cdn.poll;
    };
    const origin = release.pointerMetadata ? await (release.originWait ?? awaitOriginPointer(release, written, options)) : null;
    if (origin?.fresh) {
      results = await Promise.allSettled(sites.map((site) => confirmSite(db, release, site, targetsOf(site), options, { cdn: cdnPoll })));
    } else {
      await cdnPoll();
      results = await Promise.allSettled(sites.map((site) => confirmSite(db, release, site, targetsOf(site), options)));
    }
    if (cdn.poll !== null) await cdn.poll;
  }
  const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
  if (errors.length > 0) throw new AggregateError(errors, `release ${release.number}: ${errors.length} site confirmation(s) failed`);
}

/**
 * Waits for the origin route to name the release (pointer-fresh.ts, Phase 1b) and logs the outcome,
 * one line per release whose pointer was written. Null (and no line) without a project URL. Never throws; bounded by
 * ORIGIN_WAIT_MAX_MS and by the run deadline as the CDN poll is (pointerWaitEnd).
 */
async function awaitOriginPointer(
  release: Pick<DeliveredRelease, 'tenantSlug' | 'number'>,
  pointerWrittenAt: number,
  options: DeliveryOptions,
): Promise<OriginWaitResult | null> {
  let projectUrl: string;
  try {
    projectUrl = supabaseUrl();
  } catch {
    return null;
  }
  // Like the CDN poll, never past the point where the live check's window and the finish margin
  // must still fit before the run's deadline (pointerWaitEnd).
  const now = (options.origin?.now ?? Date.now)();
  const maxMs = Math.max(0, Math.min(ORIGIN_WAIT_MAX_MS, pointerWaitEnd(pointerWrittenAt, options.runDeadline, options.timeoutMs ?? DEFAULT_TIMEOUT_MS) - now));
  const result = await waitForOriginPointer({ supabaseUrl: projectUrl, tenantSlug: release.tenantSlug, release: release.number, pointerWrittenAt, maxMs, ...options.origin });
  console.info('[cms-worker] origin pointer', { tenant: release.tenantSlug, release: release.number, ...result });
  return result;
}

/**
 * Waits for the public pointer (pointer-fresh.ts), logs the outcome, one line per delivered
 * release (decision 49.1), and stores the lag on the release (M3-08): from the pointer write to the
 * first public read that served the release (`fresh`), or to the end of the bound (not fresh, "bound
 * reached"). Its bound leaves the live check's window (`timeoutMs`) and the finish margin before the
 * run deadline. Never throws: when the project URL cannot be read, it logs and returns, the sites
 * are notified without the wait, and no lag is stored; when storing the lag fails, it logs and the
 * delivery goes on (the lag is a measurement, never a reason to hold a delivery back).
 */
async function awaitPublicPointer(db: SupabaseClient, release: DeliveredRelease, pointerWrittenAt: number, options: DeliveryOptions): Promise<void> {
  let projectUrl: string;
  try {
    projectUrl = supabaseUrl();
  } catch (error) {
    console.error(`[cms-worker] release ${release.number}: the public pointer URL is unknown; notifying without the wait`, error);
    return;
  }
  const result = await waitForPublicPointer({
    supabaseUrl: projectUrl,
    tenantSlug: release.tenantSlug,
    release: release.number,
    pointerWrittenAt,
    runDeadline: options.runDeadline,
    liveTimeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    ...options.pointer,
  });
  console.info('[cms-worker] pointer', { tenant: release.tenantSlug, release: release.number, ...result });
  await recordPointerLag(db, release, result);
}

/**
 * Stores a delivered release's pointer lag through api.worker_record_pointer_lag (M3-08), whole
 * milliseconds. The database keeps the first measurement; a release that already has one returns
 * false, which is not an error. Never throws: a failure is logged.
 */
async function recordPointerLag(db: SupabaseClient, release: DeliveredRelease, result: PointerWaitResult): Promise<void> {
  try {
    await callRpc<boolean | null>(db, 'worker_record_pointer_lag', {
      p_release_id: release.releaseId,
      p_lag_ms: Math.max(0, Math.round(result.lagMs)),
      p_fresh: result.fresh,
    });
  } catch (error) {
    console.error(`[cms-worker] release ${release.number}: the pointer lag was not recorded`, error);
  }
}

/**
 * Builds the tenant's next release and, when it is delivered, confirms it on every active site.
 * `busy` (another build is running; its worker's follow-on build or the sweep delivers what is
 * committed) and `failed` (the build alerted; the sweep rebuilds) are returned as they are. Its
 * callers follow a delivered build with followOnBuilds (R13): at most MAX_FOLLOW_ON_BUILDS more
 * while committed requests remain unreleased and the run has time.
 */
export async function deliverTenant(tenantId: string, options: DeliveryOptions & Pick<BuildOptions, 'db'> = {}): Promise<BuildResult> {
  const db = options.db ?? createAdminClient();
  // Phase 5, P2: the origin read starts the moment the pointer is uploaded, beside the build's
  // read-back and `finish`. It only reads; no site is notified until the build returns delivered.
  let originWait: Promise<OriginWaitResult | null> | undefined;
  const result = await buildRelease(tenantId, {
    db,
    onPointerWritten: (written) => {
      originWait = awaitOriginPointer(written, written.pointerWrittenAt, options);
    },
  });
  // A delivered build always carries its release id, number and bundle; the checks only narrow
  // BuildResult's optional fields (Task 21 quality r1, Minor 4).
  if (result.status !== 'delivered' || !result.bundle || !result.releaseId || result.number === undefined) {
    // A build that failed after its pointer upload: the started read (bounded, never throws) ends
    // within this run, as everything it started does. The upload succeeded, so the origin route
    // normally names the release at its first read.
    if (originWait) await originWait;
    return result;
  }
  // Called by the first site whose outcome is recorded (confirmSite), so that it takes no time from a
  // publish. A run killed before then leaves the release unmarked, and the sweep opens it.
  const opened = { releaseId: result.releaseId, tenantSlug: result.bundle.tenant, number: result.number, bundle: result.bundle, previousBundle: result.previousBundle ?? null };
  let opening: Promise<void> | undefined;
  const openOnce = () => (opening ??= openProofs(db, opened));
  try {
    await confirmRelease(
      db,
      {
        tenantId,
        tenantSlug: result.bundle.tenant,
        releaseId: result.releaseId,
        number: result.number,
        bundle: result.bundle,
        previousBundle: result.previousBundle ?? null,
        requests: result.requests ?? [],
        pointerWrittenAt: result.pointerWrittenAt,
        ...(result.pointerMetadata ? { pointerMetadata: true as const } : {}),
        ...(originWait ? { originWait } : {}),
        openProofs: openOnce,
      },
      options,
    );
  } finally {
    await proveAgain(db, { releaseId: result.releaseId, tenantSlug: result.bundle.tenant, number: result.number, requests: result.requests ?? [] });
    // Also when confirmRelease used no origin wait (no active site) or threw before it did.
    if (originWait) await originWait;
    // Also when there was no site, or none was checked: opened within this run.
    await openOnce();
  }
  return result;
}

/** R13: a run builds at most this many releases after its first delivered one (followOnBuilds). */
export const MAX_FOLLOW_ON_BUILDS = 3;

/**
 * R13: a follow-on build starts only with at least this long left before the run's deadline: the
 * run's own budget for one build and its confirmation (pointer-fresh.ts): up to 110 s for the
 * build, the live check's window (60 s) and the finish margin (10 s). A worker killed mid-build
 * leaves a `building` release that blocks the tenant until the sweep fails it at
 * STALE_RELEASE_SECONDS (420 s), far longer than waiting for the sweep's next build.
 */
export const FOLLOW_ON_MIN_REMAINING_MS = 180_000;

/**
 * The follow-on build (R13; docs-1.0:docs/king/OPEN-ISSUES.md, docs-1.0:docs/plans/2026-12-04-phase5-plan.md §7.2).
 * A release links only the committed requests its snapshot saw, and a request committed while its
 * tenant's build runs finds the tenant busy, so its own worker ends. So after a delivered build
 * (`first`), the same run asks the database whether the tenant still has committed requests in no
 * release (api.worker_has_unreleased_commits) and, if so, builds and delivers once more
 * (deliverTenant), up to MAX_FOLLOW_ON_BUILDS times. Only a delivered build continues: `busy`
 * means another worker's build carries them (and that worker follows on itself), `failed` that the
 * sweep rebuilds on its schedule (M3-02).
 *
 * Every build still goes through api.worker_begin_release, one building release per tenant: two
 * workers that both decide to follow on get one build and one `busy`. A request committed while a
 * build ran was committed before that build finished, so the check after it sees the request.
 *
 * Bounded by the run: no follow-on starts without a run deadline or with less than
 * FOLLOW_ON_MIN_REMAINING_MS left (read before each build, on the wall clock the deadline is set
 * by; `options.now` is the retry schedule's clock and may be moved by tests). Never throws: a
 * failed check or build is logged and ends the follow-on, and the sweep stays the backstop.
 */
export async function followOnBuilds(db: SupabaseClient, tenantId: string, first: BuildResult, options: DeliveryOptions): Promise<void> {
  if (first.status !== 'delivered') return;
  for (let attempt = 1; attempt <= MAX_FOLLOW_ON_BUILDS; attempt++) {
    if (options.runDeadline === undefined) return;
    const remainingMs = options.runDeadline - Date.now();
    if (remainingMs < FOLLOW_ON_MIN_REMAINING_MS) {
      console.info('[cms-worker] follow-on build skipped: too little time left in the run', { tenant: tenantId, attempt, remainingMs });
      return;
    }
    try {
      if (!(await callRpc<boolean | null>(db, 'worker_has_unreleased_commits', { p_tenant_id: tenantId }))) return;
      console.info('[cms-worker] follow-on build', { tenant: tenantId, attempt });
      const result = await deliverTenant(tenantId, { ...options, db });
      if (result.status !== 'delivered') return;
    } catch (error) {
      console.error(`[cms-worker] follow-on build ${attempt} of tenant ${tenantId} failed; the sweep picks up what is left`, error);
      return;
    }
  }
}
