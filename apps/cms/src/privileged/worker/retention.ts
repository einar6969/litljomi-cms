// Retention and public-media cleanup (spec §5.6 "Withdrawal", §7.2 "Retention", §8.4; plan M3-06;
// deferred Minor Task 20 security r1). By the earlier rule, which applies to a tenant without the switch
// below: only the current and the previous release stay public, and an hour after a release is
// delivered, the release before the previous one is deleted from
// `delivery`, with the `media-public` objects no remaining release references. Failed builds'
// objects go the same way, so nothing a build wrote stays public at an unrecorded path.
//
// The database decides what has expired and what is still referenced
// (api.worker_claim_release_cleanup_v2, which also clears the claimed media's public_path, so a later
// build copies it again). The sweep deletes the claimed objects through the Storage API and then
// marks the releases cleaned (api.worker_finish_release_cleanup). When a deletion fails, the claim
// is released at once and a later sweep claims the release again.
//
// **By expiry** (decision 107; migration 20261220150000_retention_expiry). For a tenant whose switch
// `retention_expiry` is on, the claim follows the new rule: a release goes an hour after the next one
// was delivered, once every active site is confirmed on something newer, and at two hours regardless,
// with one alert per release and site (`release.expired_unsettled`), emailed once per site and outage.
// Since 2026-12-27 the switch is on for every tenant, by a row for all (decision 109); a tenant without
// it would claim by the earlier rule. What the new rule names is also recorded for every tenant, once per
// release when it first names it (recordExpiry; cms.release_expiries), whatever its switch.
//
// That rule can delete the release just before the latest, which a later check may ask about. So what
// a check can see of it is stored on the release before its bundle is deleted (releaseEntries in
// bundles.ts). It is tried KEEP_TRIES times; failing that does not keep a replaced release public: one
// alert is raised (`release.entries_not_kept`), and the checks that ask for it fail and confirm nothing.
//
// Paths are built here, through storage-paths, never taken from the database as strings: an asset
// whose filename the build would refuse was never copied, so it has nothing to delete.
import type { SupabaseClient } from '../../lib/supabase/types';
import { alert } from './alerts';
import { supabaseReleaseStorage } from './build-release';
import { readBundle, releaseEntries } from './bundles';
import { failureCodeOf } from './failure-code';
import { isMissingFunction } from './proofs';
import { callRpc } from './rpc';
import { deliveryBundlePath, publicMediaPath } from './storage-paths';

/** Expired releases claimed per sweep at most. */
export const RELEASES_PER_SWEEP = 20;

/** Storage's batch delete limit (names per remove call). */
const REMOVE_BATCH = 1000;

const DELIVERY = 'delivery';
const MEDIA_PUBLIC = 'media-public';

/** Releases one log line of recordExpiry names at most; the rest are counted, and all are in the table. */
export const EXPIRY_NAMED = 20;

/** How often the entries of a bundle about to be deleted are tried to be kept, and the pause between tries. */
export const KEEP_TRIES = 3;
export const KEEP_PAUSE_MS = 500;

/** A row of api.worker_claim_release_cleanup_v2: a release's bundle (no asset) or one of its media objects. */
type ClaimRow = {
  release_id: string;
  tenant_id: string;
  tenant_slug: string;
  release_number: number;
  asset_id: string | null;
  filename: string | null;
  /** On the bundle's row, when the two hours ran out: the sites not confirmed on anything newer, and not alerted for yet. */
  unsettled_site_ids?: string[] | null;
  /** On the bundle's row: the release before the tenant's latest, whose entries are kept. */
  keep_entries?: boolean;
};

/** A row of api.worker_record_release_expiry. */
type NamedRow = {
  release_id: string;
  tenant_slug: string;
  release_number: number;
  successor_number: number;
  reason: 'settled' | 'deadline';
  unsettled_site_ids: string[];
  asset_ids: string[];
  today: boolean;
};

export type RetentionOptions = {
  /** The worker's clock, for the hour after delivery (§7.2); tests simulate time through it. */
  now?: () => Date;
  limit?: number;
  /** The pause between two tries at keeping a release's entries (KEEP_PAUSE_MS); for tests. */
  keepPauseMs?: number;
};

export type RetentionResult = {
  /** Releases whose public files are now deleted. */
  releaseIds: string[];
  /** Object names removed, per bucket. */
  removed: { delivery: string[]; mediaPublic: string[] };
};

/**
 * Records what the new rule names, of every tenant whatever its switch, once per release when
 * the rule first names it (cms.release_expiries), and logs those in one line: ids, numbers, reasons
 * and counts, and whether the earlier rule deletes it too. Silent on every other minute. Never throws.
 */
export async function recordExpiry(db: SupabaseClient, now: string): Promise<void> {
  try {
    const rows = (await callRpc<NamedRow[] | null>(db, 'worker_record_release_expiry', { p_now: now })) ?? [];
    if (rows.length === 0) return;
    const named = rows.slice(0, EXPIRY_NAMED).map((r) => ({
      tenant: r.tenant_slug,
      release: r.release_number,
      releaseId: r.release_id,
      successor: r.successor_number,
      reason: r.reason,
      ...(r.unsettled_site_ids.length > 0 ? { unsettled: r.unsettled_site_ids } : {}),
      media: r.asset_ids.length,
      today: r.today,
    }));
    console.info(`[cms-worker] retention: due by expiry ${JSON.stringify({ releases: rows.length, named })}`);
  } catch (error) {
    if (isMissingFunction(error)) console.warn('[cms-worker] retention: the database has no api.worker_record_release_expiry yet');
    else console.error('[cms-worker] retention: what is due by expiry could not be recorded', error);
  }
}

/** The claim; a database without the one that knows expiry (the app deployed before the migration) is asked the earlier one. */
async function claim(db: SupabaseClient, args: { p_now: string; p_limit: number }): Promise<ClaimRow[]> {
  try {
    return (await callRpc<ClaimRow[] | null>(db, 'worker_claim_release_cleanup_v2', args)) ?? [];
  } catch (error) {
    if (!isMissingFunction(error)) throw error;
    console.warn('[cms-worker] retention: the database has no api.worker_claim_release_cleanup_v2 yet');
    return (await callRpc<ClaimRow[] | null>(db, 'worker_claim_release_cleanup', args)) ?? [];
  }
}

/** A row of api.worker_sites_last_confirmed: a site and the newest release it confirmed (null: none). */
type LastConfirmed = { site_id: string; release_id: string | null; release_number: number | null };

/**
 * Each site's outage, as the alert names it: the newest release the site confirmed, or `never`, but only
 * when that release isn't newer than the one deleted (the outage includes the release last confirmed, which
 * may be the one deleted at its deadline). A site that confirmed a newer one between the claim and
 * this read isn't in that outage any more, and keying its alert by the newer release would use up the
 * email of its next one: it gets no outage, and the alert is keyed by the release and the site. Null when
 * the database can't say (no api.worker_sites_last_confirmed yet, or it failed): every alert is then keyed
 * by the release and the site, as before. Never throws.
 */
async function outagesOf(db: SupabaseClient, sites: string[], deleted: number): Promise<Map<string, string> | null> {
  try {
    const rows = (await callRpc<LastConfirmed[] | null>(db, 'worker_sites_last_confirmed', { p_site_ids: sites })) ?? [];
    return new Map(
      rows
        .filter((r) => r.release_id === null || (r.release_number !== null && r.release_number <= deleted))
        .map((r) => [r.site_id, r.release_id ?? 'never']),
    );
  } catch (error) {
    if (isMissingFunction(error)) console.warn('[cms-worker] retention: the database has no api.worker_sites_last_confirmed yet');
    else console.error('[cms-worker] retention: the sites\' outages could not be read', error);
    return null;
  }
}

/**
 * One alert per site a release is deleted without, then the mark, so that a claim made again raises none.
 * The alert names the site's outage, by which its email is sent once per site and outage (Einar, 2026-12-21;
 * alert-email.ts, incidentOf): every alert is still logged and recorded, and every release marked. A worker
 * that stops before the mark leaves the release claimed; the claim taken again raises the alert again, and
 * its email was claimed already. Never throws.
 */
async function alertUnsettled(db: SupabaseClient, row: ClaimRow): Promise<void> {
  const sites = row.unsettled_site_ids ?? [];
  if (sites.length === 0) return;
  const outages = await outagesOf(db, sites, row.release_number);
  await Promise.all(
    sites.map((siteId) => {
      const outage = outages?.get(siteId);
      return alert('release.expired_unsettled', { tenantId: row.tenant_id, releaseId: row.release_id, number: row.release_number, siteId, ...(outage ? { outage } : {}) });
    }),
  );
  await callRpc(db, 'worker_mark_expiry_alerted', { p_release_id: row.release_id, p_site_ids: sites }).catch((error: unknown) => {
    console.error(`[cms-worker] retention: the alert of release ${row.release_id} could not be marked`, error);
  });
}

/** Stores what checks may still ask of the release, while its bundle is there. Never throws (see the top of this file). */
async function keepEntries(db: SupabaseClient, row: ClaimRow, pauseMs: number): Promise<void> {
  let last: unknown;
  for (let attempt = 1; attempt <= KEEP_TRIES; attempt++) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, pauseMs));
    try {
      const bundle = await readBundle(supabaseReleaseStorage(db), deliveryBundlePath(row.tenant_slug, row.release_number), row.tenant_slug, row.release_number);
      if (await callRpc<boolean>(db, 'worker_keep_release_entries', { p_release_id: row.release_id, p_entries: releaseEntries(bundle).entries })) return;
      throw new Error('the release is no longer claimed');
    } catch (error) {
      last = error;
      console.error(`[cms-worker] retention: the entries of release ${row.release_number} of ${row.tenant_slug} were not kept (try ${attempt} of ${KEEP_TRIES})`, error);
    }
  }
  await alert('release.entries_not_kept', { tenantId: row.tenant_id, releaseId: row.release_id, number: row.release_number, code: failureCodeOf(last) });
}

/**
 * Claims expired releases, deletes their bundles and the media nothing newer references, and marks
 * them cleaned. A failed claim or deletion is thrown (the sweep reports it); a failed deletion
 * first releases the claim. A release deleted at the two-hour deadline is alerted for, and what checks
 * may ask of the one before the latest is stored, before anything is deleted.
 */
export async function removeExpiredReleaseFiles(db: SupabaseClient, options: RetentionOptions = {}): Promise<RetentionResult> {
  const now = options.now ?? (() => new Date());
  const rows = await claim(db, { p_now: now().toISOString(), p_limit: options.limit ?? RELEASES_PER_SWEEP });
  const releaseIds = [...new Set(rows.map((r) => r.release_id))];
  const removed: RetentionResult['removed'] = { delivery: [], mediaPublic: [] };
  if (releaseIds.length === 0) return { releaseIds, removed };

  try {
    // Together, so that a slow alert or a second try holds the claim for as long as one takes.
    await Promise.all(
      rows
        .filter((row) => row.asset_id === null)
        .flatMap((row) => [alertUnsettled(db, row), ...(row.keep_entries ? [keepEntries(db, row, options.keepPauseMs ?? KEEP_PAUSE_MS)] : [])]),
    );
    for (const row of rows) {
      if (row.asset_id === null) {
        removed.delivery.push(deliveryBundlePath(row.tenant_slug, row.release_number));
        continue;
      }
      const path = mediaPathOrNull(row.tenant_slug, row.asset_id, row.filename);
      if (path !== null) removed.mediaPublic.push(path);
    }
    await removeAll(db, DELIVERY, removed.delivery);
    await removeAll(db, MEDIA_PUBLIC, removed.mediaPublic);
  } catch (error) {
    await callRpc(db, 'worker_finish_release_cleanup', { p_release_ids: releaseIds, p_deleted: false }).catch((releaseError: unknown) => {
      console.error('[cms-worker] retention: the claim could not be released', releaseError);
    });
    throw error;
  }
  await callRpc(db, 'worker_finish_release_cleanup', { p_release_ids: releaseIds, p_deleted: true });
  return { releaseIds, removed };
}

/** The media object's path, or null for a filename the build refuses (never copied). */
function mediaPathOrNull(slug: string, assetId: string, filename: string | null): string | null {
  if (filename === null) return null;
  try {
    return publicMediaPath(slug, assetId, filename);
  } catch {
    return null;
  }
}

async function removeAll(db: SupabaseClient, bucket: string, names: string[]): Promise<void> {
  for (let i = 0; i < names.length; i += REMOVE_BATCH) {
    const batch = names.slice(i, i + REMOVE_BATCH);
    const { error } = await db.storage.from(bucket).remove(batch);
    if (error) throw new Error(`${bucket} remove(${batch.length} objects): ${error.message}`, { cause: error });
  }
}
