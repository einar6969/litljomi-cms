// The sweep's step 3b: live checks of entries published before a site was connected (spec §7.4;
// migration 20261116120000_site_entry_checks). Generic: every tenant, every site.
//
// An entry published while its tenant had no site (the runbook connects the site last), or before
// a second site was added, has a release that never reached that site, so no delivery ever checked
// it there. A later release's confirmation proves nothing about it (§7.4). The sweep checks it
// itself, with the same per-entry proof as a delivery: the module's checks for the entry, its id and
// content hash in its entry markers on those pages, and its media answering 200, against the
// release the site serves (the pointer). Nothing is published again: no request, revision or release
// is written, and no publication timestamp changes. Only cms.site_entry_checks is.
//
// Per sweep, at most ENTRY_CHECKS_PER_SWEEP entries are claimed (api.worker_claim_entry_checks:
// FOR UPDATE SKIP LOCKED and a claim token, so two sweeps never check one entry). Per site, one page
// fetcher (at most MAX_CONCURRENT_FETCHES fetches at once) and at most one resend of the latest
// release, as a delivery has. Each result is recorded under the claim token
// (api.worker_record_entry_check), which re-checks in one statement that nothing changed meanwhile:
//
//   every check passed                          -> confirmed ("Birt á vef ✓")
//   no page is checked for the type, media 200  -> nothing_checked ("Birt, ekki staðfest á vef")
//   500, timeout, old hash, no marker           -> missed: one attempt, the next on M3-02's schedule
//   the module's checks threw                   -> missed (checks_failed); so does one that asks for a
//                                                  previous release nothing is known of (readPrevious)
//   the published revision is not in the served release -> missed (not_in_release), nothing fetched
//   the pointer names another release, or the site is inactive -> released: the claim is cleared,
//                                                  no attempt counted, checked again next sweep
//   the tenth miss, or one 24 hours after the first -> unconfirmed ("Birt, ekki athugað á vef"),
//                                                  and `delivery.entry_checks_unconfirmed` once per site
//
// A record that fails is logged; its claim goes stale after 420 s and the entry is claimed again.
// A pointer or bundle that cannot be read releases the group's claims and throws (worker.step_failed).
// Against a database without the functions (the app deployed before the migration), the step is
// skipped with a log line.
import type { Bundle, BundleEntry } from '@litljomi/cms-sdk';
import { getModule } from '@/modules/registry';
import type { SupabaseClient } from '../../lib/supabase/types';
import { alert } from './alerts';
import { supabaseReleaseStorage, type ReleaseStorage } from './build-release';
import { readBundle, readPointer, readPrevious } from './bundles';
import { clockOf, mediaPrefix, once, type DeliveryOptions, type WorkerSite } from './deliver';
import { DEFAULT_TIMEOUT_MS, createPageFetcher, runLiveChecks, type LiveCheckFailure } from './live-check';
import { liveTargets, type PreviousRelease } from './live-targets';
import { notifySite } from './notify';
import { callRpc, WorkerRpcError } from './rpc';

/** At most this many entries are checked per sweep: as many as it processes requests (process-request.ts). */
export const ENTRY_CHECKS_PER_SWEEP = 10;

/** The step needs a check window (`timeoutMs`) and this margin before the run's deadline. */
export const ENTRY_CHECKS_MARGIN_MS = 30_000;

/** At most this many failures are stored with a miss (as a delivery's last_error). */
const MAX_STORED_FAILURES = 50;

/** A row of api.worker_claim_entry_checks: a claimed entry and the release its site serves. */
export type EntryCheckClaim = {
  tenant_id: string;
  tenant_slug: string;
  site_id: string;
  entry_id: string;
  request_id: string;
  revision_id: string;
  release_id: string;
  release_number: number;
  bundle_path: string | null;
  previous_bundle_path: string | null;
  attempts: number;
  claimed_at: string;
};

type Outcome = 'confirmed' | 'nothing_checked' | 'missed' | 'released';
type Recorded = { status: string; attempts: number; alert: boolean };

/** PostgREST's code for a function the schema cache does not have. */
const MISSING_FUNCTION = 'PGRST202';

/**
 * Claims, checks and records the entries due (see the top of this file). Resolves with nothing when
 * there was nothing to do or the step was skipped; throws when a group could not be read.
 */
export async function checkEntriesBeforeSite(db: SupabaseClient, options: DeliveryOptions = {}): Promise<void> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (options.runDeadline !== undefined && options.runDeadline - Date.now() < timeoutMs + ENTRY_CHECKS_MARGIN_MS) {
    console.info('[cms-worker] entry checks: skipped, no time left in this run');
    return;
  }
  let claimed: EntryCheckClaim[];
  try {
    claimed = (await callRpc<EntryCheckClaim[] | null>(db, 'worker_claim_entry_checks', { p_now: clockOf(options), p_limit: ENTRY_CHECKS_PER_SWEEP })) ?? [];
  } catch (error) {
    if (error instanceof WorkerRpcError && error.code === MISSING_FUNCTION) {
      console.warn('[cms-worker] entry checks: skipped, the database has no api.worker_claim_entry_checks yet');
      return;
    }
    throw error;
  }
  if (claimed.length === 0) return;

  // One group per site: a tenant has one latest release, so each site's rows share it.
  const bySite = new Map<string, EntryCheckClaim[]>();
  for (const row of claimed) bySite.set(row.site_id, [...(bySite.get(row.site_id) ?? []), row]);
  const storage = supabaseReleaseStorage(db);
  const results = await Promise.allSettled([...bySite.values()].map((rows) => checkSite(db, storage, rows, options)));
  const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
  if (errors.length > 0) throw new AggregateError(errors, `entry checks: ${errors.length} site(s) could not be checked`);
}

/** Records one result under its claim token; logs and gives null when the record fails. */
async function record(db: SupabaseClient, row: EntryCheckClaim, outcome: Outcome, hash: string | null, error: unknown, options: DeliveryOptions): Promise<Recorded | null> {
  try {
    const rows = await callRpc<Recorded[] | null>(db, 'worker_record_entry_check', {
      p_site_id: row.site_id,
      p_entry_id: row.entry_id,
      p_claimed_at: row.claimed_at,
      p_outcome: outcome,
      p_release_id: row.release_id,
      p_content_hash: hash,
      p_error: error ?? null,
      p_now: clockOf(options),
    });
    const recorded = rows?.[0] ?? null;
    if (recorded?.alert) {
      await alert('delivery.entry_checks_unconfirmed', { tenantId: row.tenant_id, siteId: row.site_id, entryId: row.entry_id, attempts: recorded.attempts });
    }
    return recorded;
  } catch (e) {
    console.error(`[cms-worker] entry check of ${row.entry_id} on site ${row.site_id} could not be recorded`, e);
    return null;
  }
}

const releaseAll = (db: SupabaseClient, rows: EntryCheckClaim[], options: DeliveryOptions) =>
  Promise.all(rows.map((row) => record(db, row, 'released', null, null, options)));

function findEntry(bundle: Bundle, id: string): BundleEntry | null {
  for (const list of Object.values(bundle.entries)) {
    const found = list.find((e) => e.id === id);
    if (found) return found;
  }
  return null;
}

async function checkSite(db: SupabaseClient, storage: Pick<ReleaseStorage, 'download'>, rows: EntryCheckClaim[], options: DeliveryOptions): Promise<void> {
  const first = rows[0]!;
  const log = { tenant: first.tenant_slug, release: first.release_number, siteId: first.site_id };
  const module = getModule(first.tenant_slug);
  const active = (await callRpc<WorkerSite[] | null>(db, 'worker_sites', { p_tenant_id: first.tenant_id })) ?? [];
  const site = active.find((s) => s.id === first.site_id);
  if (!site || !module || first.bundle_path === null) {
    await releaseAll(db, rows, options);
    if (!module) throw new Error(`no module for tenant ${first.tenant_slug}`);
    return;
  }

  // What the site serves now: the release the pointer names. Another release (the pointer moved
  // during the check) is checked by a later sweep, against that one.
  let bundle: Bundle;
  let previousBundle: PreviousRelease | null;
  try {
    const pointer = await readPointer(storage, first.tenant_slug);
    if (pointer.release !== first.release_number) {
      console.info('[cms-worker] entry checks: the pointer names another release; checked later', { ...log, pointer: pointer.release });
      await releaseAll(db, rows, options);
      return;
    }
    bundle = await readBundle(storage, first.bundle_path, first.tenant_slug, first.release_number);
    ({ previous: previousBundle } = await readPrevious(db, storage, first.release_id, first.previous_bundle_path, first.tenant_slug));
  } catch (error) {
    await releaseAll(db, rows, options);
    throw error;
  }

  const payload = { tenant: first.tenant_slug, release: first.release_number };
  const resend = once(async () => {
    let ok = false;
    try {
      ok = (await notifySite(site, payload)).ok;
    } finally {
      console.info('[cms-worker] entry checks: resend', { ...log, ok });
    }
  });
  const fetchPage = createPageFetcher();
  const prefix = mediaPrefix();
  const counts: Record<Outcome, number> = { confirmed: 0, nothing_checked: 0, missed: 0, released: 0 };

  await Promise.all(
    rows.map(async (row) => {
      const outcome = await checkEntry(row);
      counts[outcome.outcome]++;
      await record(db, row, outcome.outcome, outcome.hash, outcome.error, options);
    }),
  );
  console.info('[cms-worker] entry checks', { ...log, ...counts });

  async function checkEntry(row: EntryCheckClaim): Promise<{ outcome: Outcome; hash: string | null; error: unknown }> {
    const inRelease = findEntry(bundle, row.entry_id);
    // The entry's own published revision must be what the site serves; otherwise nothing proves it.
    if (!inRelease || inRelease.revisionId !== row.revision_id) return { outcome: 'missed', hash: null, error: { code: 'not_in_release' } };
    const [target] = liveTargets(module!, { bundle, previousBundle, requests: [{ id: row.request_id, entryId: row.entry_id, action: 'publish', wasDelivered: true }] }, prefix);
    if (!target) return { outcome: 'missed', hash: null, error: { code: 'not_in_release' } };
    if (target.failure !== null) return { outcome: 'missed', hash: target.contentHash, error: { code: target.failure } };
    const result = await runLiveChecks({
      baseUrl: site!.base_url,
      checks: target.checks,
      ownPath: target.ownPath,
      entry: { id: row.entry_id, contentHash: target.contentHash },
      mediaUrls: target.mediaUrls,
      resend,
      fetchPage,
      pollMs: options.pollMs,
      timeoutMs: options.timeoutMs,
    });
    if (result.failures.length === 0) return { outcome: target.nothingChecked ? 'nothing_checked' : 'confirmed', hash: target.contentHash, error: null };
    return { outcome: 'missed', hash: target.contentHash, error: missError(result.failures) };
  }
}

const missError = (failures: LiveCheckFailure[]) => ({
  code: 'live_not_confirmed',
  failures: failures.slice(0, MAX_STORED_FAILURES),
  ...(failures.length > MAX_STORED_FAILURES ? { more: failures.length - MAX_STORED_FAILURES } : {}),
});
