// What each site was shown to hold, following what a release changed (decision 107, point 5; spec §7.4;
// migration 20261220110000_site_proofs). Two steps of a delivery; the third, the sweep's checks, is in
// proof-checks.ts.
//
//   - openProofs: after a delivered build, a proof is opened on every active site for each entry the
//     release changed (cms.release_changes), and for each manually ordered type whose declared
//     sequences it changed. Beside the delivery, never in its way.
//   - recordDeliveryProofs: what a delivery's live check found for the entries of its own requests is
//     recorded on their proofs, after the delivery's own record, so they are proven as before and in
//     the same time.
//
// **In shadow.** Nothing an editor sees reads the proofs, and nothing here may fail or hold back what
// exists: both functions log what goes wrong and never throw, a database without the functions (the
// app deployed before the migration) included. No alert is raised and no webhook sent.
import type { LiveCheck } from '@litljomi/cms-schema';
import type { Bundle } from '@litljomi/cms-sdk';
import { getModule } from '@/modules/registry';
import type { SupabaseClient } from '../../lib/supabase/types';
import type { LinkedRequest } from './build-release';
import { liveTargets } from './live-targets';
import { changedOrders } from './order-check';
import { releaseChanges } from './release-changes';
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

/** A delivered release, as opening its proofs needs it. */
export type OpenedRelease = { releaseId: string; tenantSlug: string; number: number; bundle: Bundle; previousBundle: Bundle | null };

/**
 * Opens the proofs of a delivered release (api.worker_open_proofs). The database reads what changed,
 * and to which hash, from the release's own record; what is computed here is what only the bundles and
 * the module can say: the checks of the removed entries, and the changed orders. Never throws.
 */
export async function openProofs(db: SupabaseClient, release: OpenedRelease): Promise<void> {
  try {
    // Yields first: the delivery this runs beside has sent its own first request before this computes.
    await Promise.resolve();
    const module = getModule(release.tenantSlug);
    if (!module) throw new Error(`no module for tenant ${release.tenantSlug}`);
    const changes = releaseChanges(release.previousBundle, release.bundle);
    const orders = changedOrders(module, release.bundle, release.previousBundle);
    if (changes.length === 0 && orders.length === 0) return;
    // As a withdrawal is checked (live-targets.ts), whatever removed the entry.
    const removed = changes.filter((c) => c.change === 'removed').map((c) => ({ id: '', entryId: c.entryId, action: 'unpublish' as const, wasDelivered: true }));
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

function logFailure(what: string, error: unknown): void {
  if (isMissingFunction(error)) console.warn(`[cms-worker] proofs: ${(error as WorkerRpcError).fn} is not in the database yet`);
  else console.error(`[cms-worker] ${what}`, error);
}

/**
 * After the delivery of a release that sends something again (decision 107, point 4): the proofs of
 * those entries that had not succeeded start over, for the sweep to check (api.worker_prove_again). The
 * content is the same, so a proof already made stands. Nothing is called for any other release. Never throws.
 */
export async function proveAgain(db: SupabaseClient, release: { releaseId: string; tenantSlug: string; number: number; requests: readonly LinkedRequest[] }): Promise<void> {
  if (!release.requests.some((r) => r.action === 'redeliver')) return;
  try {
    const entries = await callRpc<number>(db, 'worker_prove_again', { p_release_id: release.releaseId });
    console.info('[cms-worker] proofs started over', { tenant: release.tenantSlug, release: release.number, entries });
  } catch (error) {
    logFailure(`release ${release.number}: the proofs of what it sent again could not be started over`, error);
  }
}

/** What a delivery's live check found for one entry of its requests. */
export type DeliveryOutcome = { entryId: string; contentHash: string | null; outcome: 'confirmed' | 'nothing_checked' | 'missed'; error: unknown };

/** A row of api.worker_record_delivery_proofs: the entry's proof afterwards; nulls when it has none. */
export type ProofRow = { entry_id: string; release_number: number | null; status: string | null; attempts: number | null };

/**
 * Whether an entry's proof says what the delivery's live status says (the shadow's evidence, plan
 * section 8, gate 2b). `agrees` is null when there is nothing to compare: no proof (the release did not
 * change what the site holds of the entry, or it could not be opened), or one a newer release has taken
 * over. The live status is the delivery's, one for all its entries, so a disagreement has a reason:
 *
 *   another_entry_missed  the delivery is not confirmed for another of its entries; this one passed
 *   proven_earlier        this one missed now, and the same content was proven on the site before
 *   not_recorded          the delivery is confirmed and the proof is not: never expected
 */
export function compareProof(release: number, live: 'ok' | 'not_confirmed', missed: boolean, row: ProofRow | undefined): { agrees: boolean | null; reason?: string } {
  if (!row || row.status === null) return { agrees: null, reason: 'no_proof' };
  if (row.release_number !== release) return { agrees: null, reason: 'newer_release' };
  const proven = row.status === 'confirmed' || row.status === 'nothing_checked';
  if (proven === (live === 'ok')) return { agrees: true };
  return { agrees: false, reason: proven ? (missed ? 'proven_earlier' : 'another_entry_missed') : 'not_recorded' };
}

/**
 * Records a delivery's outcomes on the proofs of the same release (api.worker_record_delivery_proofs)
 * and logs one comparison line per entry: ids and codes only. Never throws.
 */
export async function recordDeliveryProofs(
  db: SupabaseClient,
  delivery: { releaseId: string; tenantSlug: string; number: number; siteId: string; live: 'ok' | 'not_confirmed'; at: string },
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
    const byEntry = new Map((rows ?? []).map((r) => [r.entry_id, r]));
    for (const o of outcomes) {
      const row = byEntry.get(o.entryId);
      console.info('[cms-worker] proof', {
        tenant: delivery.tenantSlug,
        release: delivery.number,
        siteId: delivery.siteId,
        entryId: o.entryId,
        live: delivery.live,
        proof: row?.status ?? null,
        ...compareProof(delivery.number, delivery.live, o.outcome === 'missed', row),
      });
    }
  } catch (error) {
    logFailure(`release ${delivery.number}: the delivery's proofs on site ${delivery.siteId} could not be recorded`, error);
  }
}
