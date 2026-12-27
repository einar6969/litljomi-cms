// The sweep's step 3c: the proofs no delivery checks (decision 107, point 5; spec §7.4; migration
// 20261220110000_site_proofs). A release changes entries nobody asked to publish: a caption reaches
// every entry that shows the file, a title every entry that refers to it. Their proofs were opened by
// the delivery (proofs.ts); here they are checked, with the same per-entry proof as a delivery, and so
// are the manually ordered types' declared pages (order-check.ts) and the proofs a superseded or
// exhausted delivery left.
//
// Per sweep, at most PROOFS_PER_SWEEP are claimed (api.worker_claim_proofs: SKIP LOCKED and a claim
// token, so two sweeps never check one), and per site one page fetcher is shared, so that entries on
// one page share its fetch. Everything is checked against the release the pointer names:
//
//   - an entry expected there: the module's checks, computed now from that release (they depend on it:
//     the home page's newest three), its hash and its media. Never stored checks. When the release
//     holds another hash than the proof's, the proof is `outdated`: the release that changed the entry
//     opens it anew;
//   - an entry expected gone: the checks stored when it was removed. `outdated` when the release holds
//     it again;
//   - an order: the sequences the module declares for that release, `outdated` when they aren't the
//     proof's.
//
// **The second look** (`second`). A proof a delivery recorded repeats the delivery's own look at the
// page, so that the two agree says nothing. At least five minutes later the sweep fetches the entry's
// pages once, by itself, with the checks of the release the pointer names then, and records what it saw
// beside the first, with one retry after a miss. It has what the pending proofs leave of the ten.
//
// Before the checks, releases whose proofs were never opened are opened (openLostProofs).
//
// Outcomes are recorded under the claim, and only while the proof still names the release and hash that
// was checked (api.worker_record_proof, api.worker_record_order_proof): an older proof never overwrites
// a newer one.
//
// No webhook is sent and no alert raised. The editor's status reads an entry's result where the switch
// `status_by_content` is on, which since 2026-12-27 is every tenant (stage 2b); no status reads an order's.
// The steps never fail the sweep: they log and return. It looks at a page for PROOF_TIMEOUT_MS only, so
// a page that misses does not hold up the sweep's later steps.
import type { OrderedPage } from '@litljomi/cms-schema';
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import { getModule } from '@/modules/registry';
import type { SupabaseClient } from '../../lib/supabase/types';
import { supabaseReleaseStorage, type ReleaseStorage } from './build-release';
import { readBundle, readPointer, readPrevious } from './bundles';
import { clockOf, mediaPrefix, type DeliveryOptions, type WorkerSite } from './deliver';
import { ENTRY_CHECKS_MARGIN_MS } from './entry-checks';
import { createPageFetcher, runLiveChecks, type LiveCheckFailure } from './live-check';
import { liveTargets, type PreviousRelease } from './live-targets';
import { declaredOrder, runOrderChecks, samePages } from './order-check';
import { isMissingFunction, openProofs, type AbsentChecks } from './proofs';
import { callRpc } from './rpc';

/** At most this many proofs are checked per sweep, as many as the checks before a site (entry-checks.ts). */
export const PROOFS_PER_SWEEP = 10;
/** How long a page is looked at: its first request after the notification rebuilds it, so seconds do. */
export const PROOF_TIMEOUT_MS = 15_000;
/** At most this many failures are stored with a miss (as a delivery's last_error). */
const MAX_STORED_FAILURES = 50;

/** A row of api.worker_claim_proofs: a claimed proof, and the release its site serves (`current_*`). */
export type ProofClaim = {
  tenant_id: string;
  tenant_slug: string;
  site_id: string;
  release_id: string;
  release_number: number;
  attempts: number;
  claimed_at: string;
  current_release_id: string;
  current_release_number: number;
  bundle_path: string | null;
  previous_bundle_path: string | null;
} & (
  | { kind: 'entry'; entry_id: string; expect: 'present' | 'absent'; content_hash: string | null; absent_checks: AbsentChecks | null }
  | { kind: 'second'; entry_id: string; content_hash: string }
  | { kind: 'order'; type: string; pages: OrderedPage[] }
);

type Outcome = 'confirmed' | 'nothing_checked' | 'missed' | 'released' | 'outdated';
type Result = { outcome: Outcome; error?: unknown };

/** A row of api.worker_releases_to_open. */
type ReleaseToOpen = { release_id: string; tenant_slug: string; release_number: number; bundle_path: string; previous_bundle_path: string | null };

/**
 * Opens the proofs of every latest release that has none opened 420 s after it was delivered: its
 * worker was killed first, or the call failed (api.worker_releases_to_open). Never throws.
 */
export async function openLostProofs(db: SupabaseClient, options: DeliveryOptions = {}): Promise<void> {
  try {
    const lost = (await callRpc<ReleaseToOpen[] | null>(db, 'worker_releases_to_open', { p_now: clockOf(options) })) ?? [];
    const storage = supabaseReleaseStorage(db);
    for (const r of lost) {
      // The sweep's later steps and its own alerts come first: what is left is listed again.
      if (options.runDeadline !== undefined && options.runDeadline - Date.now() < ENTRY_CHECKS_MARGIN_MS) {
        console.info('[cms-worker] proofs: opening stopped, no time left in this run');
        return;
      }
      try {
        const bundle = await readBundle(storage, r.bundle_path, r.tenant_slug, r.release_number);
        const { previous } = await readPrevious(db, storage, r.release_id, r.previous_bundle_path, r.tenant_slug);
        await openProofs(db, { releaseId: r.release_id, tenantSlug: r.tenant_slug, number: r.release_number, bundle, previousBundle: previous });
      } catch (error) {
        console.error(`[cms-worker] proofs: release ${r.release_number} of ${r.tenant_slug} could not be opened`, error);
      }
    }
  } catch (error) {
    logStep('worker_releases_to_open', error);
  }
}

function logStep(fn: string, error: unknown): void {
  if (isMissingFunction(error)) console.warn(`[cms-worker] proofs: skipped, the database has no api.${fn} yet`);
  else console.error('[cms-worker] proofs: the step failed', error);
}

/** Claims, checks and records the proofs that are due (see the top of this file). Never throws. */
export async function checkProofs(db: SupabaseClient, options: DeliveryOptions = {}): Promise<void> {
  try {
    const timeoutMs = Math.min(options.timeoutMs ?? PROOF_TIMEOUT_MS, PROOF_TIMEOUT_MS);
    if (options.runDeadline !== undefined && options.runDeadline - Date.now() < timeoutMs + ENTRY_CHECKS_MARGIN_MS) {
      console.info('[cms-worker] proofs: skipped, no time left in this run');
      return;
    }
    const claimed = (await callRpc<ProofClaim[] | null>(db, 'worker_claim_proofs', { p_now: clockOf(options), p_limit: PROOFS_PER_SWEEP })) ?? [];
    const bySite = new Map<string, ProofClaim[]>();
    for (const row of claimed) bySite.set(row.site_id, [...(bySite.get(row.site_id) ?? []), row]);
    const storage = supabaseReleaseStorage(db);
    const results = await Promise.allSettled([...bySite.values()].map((rows) => checkSite(db, storage, rows, { ...options, timeoutMs })));
    for (const r of results) if (r.status === 'rejected') console.error('[cms-worker] proofs: a site could not be checked', r.reason);
  } catch (error) {
    logStep('worker_claim_proofs', error);
  }
}

/** Records one result under its claim; a failure is logged, and the claim goes stale after 420 s. */
async function record(db: SupabaseClient, row: ProofClaim, result: Result, options: DeliveryOptions): Promise<void> {
  const common = {
    p_site_id: row.site_id,
    p_claimed_at: row.claimed_at,
    p_release_id: row.release_id,
    p_outcome: result.outcome,
    p_error: result.error ?? null,
    p_now: clockOf(options),
  };
  try {
    if (row.kind === 'second') {
      // The entry's release holds other content by now: no look was made, and none is due any more.
      const outcome = result.outcome === 'outdated' ? 'moved' : result.outcome;
      const [saw] = (await callRpc<Array<{ second_status: string; retried: boolean }> | null>(db, 'worker_record_second_look', { ...common, p_outcome: outcome, p_entry_id: row.entry_id, p_content_hash: row.content_hash })) ?? [];
      if (saw && (outcome === 'confirmed' || outcome === 'missed')) {
        console.info('[cms-worker] second look', { tenant: row.tenant_slug, release: row.release_number, siteId: row.site_id, entryId: row.entry_id, agrees: outcome === 'confirmed', retried: saw.retried });
      }
    } else if (row.kind === 'entry') await callRpc(db, 'worker_record_proof', { ...common, p_entry_id: row.entry_id, p_content_hash: row.content_hash });
    else await callRpc(db, 'worker_record_order_proof', { ...common, p_type: row.type });
  } catch (error) {
    console.error(`[cms-worker] proofs: the check of ${row.kind === 'order' ? row.type : row.entry_id} on site ${row.site_id} could not be recorded`, error);
  }
}

function findEntry(bundle: Bundle, id: string): BundleEntry | null {
  for (const list of Object.values(bundle.entries)) {
    const found = list.find((e) => e.id === id);
    if (found) return found;
  }
  return null;
}

async function checkSite(
  db: SupabaseClient,
  storage: Pick<ReleaseStorage, 'download'>,
  rows: ProofClaim[],
  options: DeliveryOptions,
): Promise<void> {
  const first = rows[0]!;
  const slug = first.tenant_slug;
  const log = { tenant: slug, release: first.current_release_number, siteId: first.site_id };
  const counts: Record<Outcome, number> = { confirmed: 0, nothing_checked: 0, missed: 0, released: 0, outdated: 0 };
  const settle = async (row: ProofClaim, result: Result) => {
    counts[result.outcome]++;
    await record(db, row, result, options);
  };
  // No look could be made. For a proof that is a miss, on the schedule of any other, so that one that
  // never can be made ends; a second look is put off.
  const putOff = (code: string) => Promise.all(rows.map((row) => settle(row, row.kind === 'second' ? { outcome: 'released' } : { outcome: 'missed', error: { code } })));

  const module = getModule(slug);
  let site: WorkerSite | undefined;
  let bundle: Bundle;
  let previousBundle: PreviousRelease | null;
  try {
    if (!module) throw new Error(`no module for tenant ${slug}`);
    if (first.bundle_path === null) throw new Error(`release ${first.current_release_number} of ${slug} has no bundle path`);
    site = ((await callRpc<WorkerSite[] | null>(db, 'worker_sites', { p_tenant_id: first.tenant_id })) ?? []).find((s) => s.id === first.site_id);
    const pointer = await readPointer(storage, slug);
    // The site was deactivated, or the pointer moved, since the claim: checked by a later sweep.
    if (!site || pointer.release !== first.current_release_number) {
      await putOff(site ? 'pointer_moved' : 'site_inactive');
      return;
    }
    bundle = await readBundle(storage, first.bundle_path, slug, first.current_release_number);
    ({ previous: previousBundle } = await readPrevious(db, storage, first.current_release_id, first.previous_bundle_path, slug));
  } catch (error) {
    await putOff('release_unreadable');
    throw error;
  }

  const fetchPage = createPageFetcher();
  const prefix = mediaPrefix();
  // Nothing is sent again in shadow: the site was notified of this release by its own delivery.
  const look = { baseUrl: site.base_url, fetchPage, pollMs: options.pollMs, timeoutMs: options.timeoutMs };
  const pages = { ...look, resend: async () => {}, maxResends: 0 };
  const inRelease = new Set(Object.values(bundle.entries).flatMap((list) => list.map((e) => e.id)));

  const outcomeOf = (failures: LiveCheckFailure[], nothingChecked: boolean): Result =>
    failures.length === 0 ? { outcome: nothingChecked ? 'nothing_checked' : 'confirmed' } : { outcome: 'missed', error: missError(failures) };
  const outdated: Result = { outcome: 'outdated', error: { code: 'not_in_release', release: first.current_release_number } };

  await Promise.all(
    rows.map(async (row) => {
      let result: Result;
      try {
        if (row.kind === 'order') result = await checkOrderOf(row.type, row.pages);
        else if (row.kind === 'second') result = await checkPresent(row.entry_id, row.content_hash, true);
        else result = row.expect === 'present' ? await checkPresent(row.entry_id, row.content_hash) : await checkAbsent(row.entry_id, row.absent_checks);
      } catch (error) {
        // A module that throws (§7.4: a check that can't be made is never a confirmation).
        console.error(`[cms-worker] proofs: a check of ${slug} could not be made`, error);
        result = { outcome: 'missed', error: { code: 'checks_failed' } };
      }
      await settle(row, result);
    }),
  );
  console.info('[cms-worker] proofs checked', { ...log, ...counts });

  async function checkPresent(entryId: string, hash: string | null, once = false): Promise<Result> {
    if (hash === null || findEntry(bundle, entryId)?.contentHash !== hash) return outdated;
    const [target] = liveTargets(module!, { bundle, previousBundle, requests: [{ id: '', entryId, action: 'publish', wasDelivered: true }] }, prefix);
    if (!target || target.failure !== null) return { outcome: 'missed', error: { code: target?.failure ?? 'checks_failed' } };
    const { failures } = await runLiveChecks({ ...pages, checks: target.checks, ownPath: target.ownPath, entry: { id: entryId, contentHash: hash }, mediaUrls: target.mediaUrls, ...(once ? { once: true as const } : {}) });
    // A second look with no page to look at is not one.
    if (once && target.nothingChecked) return outdated;
    return outcomeOf(failures, target.nothingChecked === true);
  }

  async function checkAbsent(entryId: string, stored: AbsentChecks | null): Promise<Result> {
    if (inRelease.has(entryId)) return outdated;
    if (stored === null || stored.unchecked) return { outcome: 'missed', error: { code: 'withdrawal_unchecked' } };
    const { failures } = await runLiveChecks({ ...pages, checks: stored.checks, ownPath: stored.ownPath, entry: { id: entryId, contentHash: null }, mediaUrls: [] });
    return outcomeOf(failures, stored.checks.length === 0);
  }

  async function checkOrderOf(type: string, proof: OrderedPage[]): Promise<Result> {
    const declared = declaredOrder(module!, type, bundle);
    // The module declares nothing for the type any more: there is nothing to prove it by.
    if (declared === null) return { outcome: 'nothing_checked' };
    if (!samePages(declared, proof)) return outdated;
    const ofType = new Set((Object.hasOwn(bundle.entries, type) ? (bundle.entries[type] ?? []) : []).map((e) => e.id));
    const failures = await runOrderChecks({ ...look, pages: declared, ofType, inRelease });
    return outcomeOf(failures, declared.length === 0);
  }
}

const missError = (failures: LiveCheckFailure[]) => ({
  code: 'live_not_confirmed',
  failures: failures.slice(0, MAX_STORED_FAILURES),
  ...(failures.length > MAX_STORED_FAILURES ? { more: failures.length - MAX_STORED_FAILURES } : {}),
});
