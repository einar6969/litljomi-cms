// What each site was shown to hold, following what a release changed (decision 107, point 5; spec §7.4;
// migration 20261220110000_site_proofs). Two steps of a delivery; the third, the sweep's checks, is in
// proof-checks.ts.
//
//   - openProofs: after a delivered build, a proof is opened on every active site for each entry the
//     release changed (cms.release_changes), and for each manually ordered type whose declared
//     sequences it changed. Once a site's outcome is recorded, never before, so a publish takes as
//     long as without it. What is lost here (a worker killed first, a failed call) the sweep opens
//     later.
//   - recordDeliveryProofs: what a delivery's live check found for the entries of its own requests is
//     recorded on their proofs, after the delivery's own record, so they are proven as before and in
//     the same time. Such a proof repeats the delivery's own look, so the sweep looks once more by
//     itself, later: that second look is the evidence that the two agree.
//
// **What reads them.** The editor's status reads the entries' proofs where the switch
// `status_by_content` is on, which since 2026-12-27 is every tenant (api.publication_status,
// `content_proof`; stage 2b). Nothing here may fail or hold back what exists: both functions log what
// goes wrong and never throw, a database without the functions (the app deployed before the migration)
// included. No alert is raised and no webhook sent.
import type { LiveCheck } from '@litljomi/cms-schema';
import type { Bundle } from '@litljomi/cms-sdk';
import { getModule } from '@/modules/registry';
import type { SupabaseClient } from '../../lib/supabase/types';
import type { LinkedRequest } from './build-release';
import { liveTargets, type PreviousRelease } from './live-targets';
import { declaredOrders } from './order-check';
import { callRpc, WorkerRpcError } from './rpc';

/** PostgREST's code for a function the schema cache does not have. */
const MISSING_FUNCTION = 'PGRST202';
export const isMissingFunction = (error: unknown): boolean => error instanceof WorkerRpcError && error.code === MISSING_FUNCTION;

/** PostgreSQL's code for the transaction it ended to resolve a deadlock: nothing was written. */
const DEADLOCK = '40P01';

/**
 * The checks that prove an entry is gone, as a proof stores them: the bundle they are computed from is
 * deleted an hour after the next release. `unchecked`: they could not be computed, so nothing passes.
 */
export type AbsentChecks = { checks: LiveCheck[]; ownPath: string | null; unchecked?: true };

/**
 * A delivered release, as opening its proofs needs it. Of the release before it only which entries it
 * held and what a module's checks see of them, so what expiry keeps of a deleted bundle is enough
 * (bundles.ts, readPrevious).
 */
export type OpenedRelease = {
  releaseId: string;
  tenantSlug: string;
  number: number;
  bundle: Bundle;
  previousBundle: PreviousRelease | null;
  /** What the release carried; absent when the caller doesn't know it (the sweep). */
  requests?: readonly LinkedRequest[];
};

/**
 * The entries the release no longer holds, by id. None when nothing is known of the release before
 * (`gone`): the database then opens the removals its own record names with no checks, and they end
 * unconfirmed, never confirmed.
 */
function removedEntries(release: OpenedRelease): string[] {
  if (release.previousBundle === null || release.previousBundle === 'gone') return [];
  const held = new Set(Object.values(release.bundle.entries).flatMap((list) => list.map((e) => e.id)));
  return Object.values(release.previousBundle.entries)
    .flatMap((list) => list.map((e) => e.id))
    .filter((id) => !held.has(id))
    .sort();
}

/**
 * Opens the proofs of a delivered release (api.worker_open_proofs). The database reads what changed,
 * and to which hash, from the releases' own record; what is computed here is what only the bundles and
 * the module can say: the checks of the entries this release removed, and the declared orders. Called
 * for every delivered release, also one that changed nothing: the database marks it opened. Never throws.
 *
 * First, what the release sent again starts over, if its proof had run out (startOver). Before the
 * mark, so that one that is lost or fails heals as the opening does: the sweep opens the release again.
 */
export async function openProofs(db: SupabaseClient, release: OpenedRelease): Promise<void> {
  try {
    const module = getModule(release.tenantSlug);
    if (!module) throw new Error(`no module for tenant ${release.tenantSlug}`);
    await startOver(db, release);
    const orders = declaredOrders(module, release.bundle);
    // As a withdrawal is checked (live-targets.ts), whatever removed the entry.
    const removed = removedEntries(release).map((entryId) => ({ id: '', entryId, action: 'unpublish' as const, wasDelivered: true }));
    const absent = liveTargets(module, { bundle: release.bundle, previousBundle: release.previousBundle, requests: removed }, '').map((t) => ({
      entry_id: t.entryId,
      absent_checks: { checks: t.checks, ownPath: t.ownPath, ...(t.failure !== null ? { unchecked: true as const } : {}) } satisfies AbsentChecks,
    }));
    const open = () => callRpc<Array<{ entries: number; orders: number }> | null>(db, 'worker_open_proofs', { p_release_id: release.releaseId, p_absent: absent, p_orders: orders });
    const opened = await open().catch((error: unknown) => {
      if (error instanceof WorkerRpcError && error.code === DEADLOCK) return open();
      throw error;
    });
    console.info('[cms-worker] proofs opened', { tenant: release.tenantSlug, release: release.number, ...opened?.[0] });
  } catch (error) {
    logFailure(`release ${release.number}: its proofs could not be opened`, error);
  }
}

/**
 * A send again (decision 107, point 4) changes no content, so it opens no proof, and one already made
 * stands. One whose checks had run out starts over for the sweep (api.worker_prove_again, once for a
 * release); one still being tried is left to its schedule. Asked only when the release carries a send
 * again, or the caller doesn't know.
 */
async function startOver(db: SupabaseClient, release: OpenedRelease): Promise<void> {
  if (release.requests !== undefined && !release.requests.some((r) => r.action === 'redeliver')) return;
  try {
    const entries = await callRpc<number>(db, 'worker_prove_again', { p_release_id: release.releaseId });
    if (entries > 0) console.info('[cms-worker] proofs started over', { tenant: release.tenantSlug, release: release.number, entries });
  } catch (error) {
    // A database without the function has no send again either: the opening goes on.
    if (!isMissingFunction(error)) throw error;
  }
}

function logFailure(what: string, error: unknown): void {
  if (isMissingFunction(error)) console.warn(`[cms-worker] proofs: ${(error as WorkerRpcError).fn} is not in the database yet`);
  else console.error(`[cms-worker] ${what}`, error);
}

/** What a delivery's live check found for one entry of its requests. */
export type DeliveryOutcome = { entryId: string; contentHash: string | null; outcome: 'confirmed' | 'nothing_checked' | 'missed'; error: unknown };

/** A row of api.worker_record_delivery_proofs: the entry's proof afterwards; nulls when it has none. */
export type ProofRow = { entry_id: string; release_number: number | null; status: string | null; attempts: number | null };

/**
 * Records a delivery's outcomes on the proofs of the same release (api.worker_record_delivery_proofs).
 * An entry the delivery just passed whose proof still names this release and is not proven is logged:
 * the record was refused, which is never expected. Never throws.
 */
export async function recordDeliveryProofs(
  db: SupabaseClient,
  delivery: { releaseId: string; tenantSlug: string; number: number; siteId: string; at: string },
  outcomes: DeliveryOutcome[],
): Promise<void> {
  if (outcomes.length === 0) return;
  try {
    const rows = await callRpc<ProofRow[] | null>(db, 'worker_record_delivery_proofs', {
      p_release_id: delivery.releaseId,
      p_site_id: delivery.siteId,
      p_results: outcomes.map((o) => ({ entry_id: o.entryId, outcome: o.outcome, content_hash: o.contentHash, error: o.error ?? null })),
      p_now: delivery.at,
    });
    const passed = new Set(outcomes.filter((o) => o.outcome !== 'missed').map((o) => o.entryId));
    for (const row of rows ?? []) {
      if (!passed.has(row.entry_id) || row.release_number !== delivery.number || row.status === 'confirmed' || row.status === 'nothing_checked') continue;
      console.error('[cms-worker] a proof was not recorded', { tenant: delivery.tenantSlug, release: delivery.number, siteId: delivery.siteId, entryId: row.entry_id, proof: row.status });
    }
  } catch (error) {
    logFailure(`release ${delivery.number}: the delivery's proofs on site ${delivery.siteId} could not be recorded`, error);
  }
}
