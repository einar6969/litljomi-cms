// Retention and public-media cleanup (spec §5.6 "Withdrawal", §7.2 "Retention", §8.4; plan M3-06;
// deferred Minor Task 20 security r1). Only the current and the previous release stay public: an
// hour after a release is delivered, the release before the previous one is deleted from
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
// with one alert per release and site (`release.expired_unsettled`). No switch is on yet, and without
// one the claim is exactly today's. What the new rule would delete is measured for every tenant:
// previewExpiry logs it beside the claim, and deletes nothing.
//
// That rule can delete the release just before the latest, which a later check may ask about. So what
// a check can see of it is stored on the release before its bundle is deleted (releaseEntries in
// bundles.ts). Failing to store it does not keep a replaced release public: those checks then fail, and
// confirm nothing.
//
// Paths are built here, through storage-paths, never taken from the database as strings: an asset
// whose filename the build would refuse was never copied, so it has nothing to delete.
import type { SupabaseClient } from '../../lib/supabase/types';
import { alert } from './alerts';
import { supabaseReleaseStorage } from './build-release';
import { readBundle, releaseEntries } from './bundles';
import { isMissingFunction } from './proofs';
import { callRpc } from './rpc';
import { deliveryBundlePath, publicMediaPath } from './storage-paths';

/** Expired releases claimed per sweep at most. */
export const RELEASES_PER_SWEEP = 20;

/** Storage's batch delete limit (names per remove call). */
const REMOVE_BATCH = 1000;

const DELIVERY = 'delivery';
const MEDIA_PUBLIC = 'media-public';

/** Releases the preview's log line names at most; the rest are counted. */
export const PREVIEW_NAMED = 20;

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

/** A row of api.worker_release_expiry_preview. */
type PreviewRow = {
  release_id: string;
  tenant_slug: string;
  release_number: number;
  reason: 'settled' | 'deadline';
  unsettled_site_ids: string[];
  media_count: number;
  today: boolean;
};

export type RetentionOptions = {
  /** The worker's clock, for the hour after delivery (§7.2); tests simulate time through it. */
  now?: () => Date;
  limit?: number;
};

export type RetentionResult = {
  /** Releases whose public files are now deleted. */
  releaseIds: string[];
  /** Object names removed, per bucket. */
  removed: { delivery: string[]; mediaPublic: string[] };
};

/**
 * Logs, in one line, what the new rule would delete now, of every tenant whatever its switch: ids,
 * numbers, reasons and counts, and whether today's rule deletes it too. Silent when it names nothing.
 * It reads only, and never throws.
 */
export async function previewExpiry(db: SupabaseClient, now: string): Promise<void> {
  try {
    const rows = (await callRpc<PreviewRow[] | null>(db, 'worker_release_expiry_preview', { p_now: now })) ?? [];
    if (rows.length === 0) return;
    const named = rows.slice(0, PREVIEW_NAMED).map((r) => ({
      tenant: r.tenant_slug,
      release: r.release_number,
      releaseId: r.release_id,
      reason: r.reason,
      ...(r.unsettled_site_ids.length > 0 ? { unsettled: r.unsettled_site_ids } : {}),
      media: r.media_count,
      today: r.today,
    }));
    console.info(`[cms-worker] retention preview ${JSON.stringify({ releases: rows.length, today: rows.filter((r) => r.today).length, named })}`);
  } catch (error) {
    if (isMissingFunction(error)) console.warn('[cms-worker] retention: the database has no api.worker_release_expiry_preview yet');
    else console.error('[cms-worker] retention: the preview failed', error);
  }
}

/** The claim; a database without the one that knows expiry (the app deployed before the migration) is asked today's. */
async function claim(db: SupabaseClient, args: { p_now: string; p_limit: number }): Promise<ClaimRow[]> {
  try {
    return (await callRpc<ClaimRow[] | null>(db, 'worker_claim_release_cleanup_v2', args)) ?? [];
  } catch (error) {
    if (!isMissingFunction(error)) throw error;
    console.warn('[cms-worker] retention: the database has no api.worker_claim_release_cleanup_v2 yet');
    return (await callRpc<ClaimRow[] | null>(db, 'worker_claim_release_cleanup', args)) ?? [];
  }
}

/** One alert per site a release is deleted without, then the mark, so that a claim made again raises none. Never throws. */
async function alertUnsettled(db: SupabaseClient, row: ClaimRow): Promise<void> {
  const sites = row.unsettled_site_ids ?? [];
  if (sites.length === 0) return;
  for (const siteId of sites) {
    await alert('release.expired_unsettled', { tenantId: row.tenant_id, releaseId: row.release_id, number: row.release_number, siteId });
  }
  await callRpc(db, 'worker_mark_expiry_alerted', { p_release_id: row.release_id, p_site_ids: sites }).catch((error: unknown) => {
    console.error(`[cms-worker] retention: the alert of release ${row.release_id} could not be marked`, error);
  });
}

/** Stores what checks may still ask of the release, while its bundle is there. Never throws (see the top of this file). */
async function keepEntries(db: SupabaseClient, row: ClaimRow): Promise<void> {
  try {
    const bundle = await readBundle(supabaseReleaseStorage(db), deliveryBundlePath(row.tenant_slug, row.release_number), row.tenant_slug, row.release_number);
    await callRpc<boolean>(db, 'worker_keep_release_entries', { p_release_id: row.release_id, p_entries: releaseEntries(bundle).entries });
  } catch (error) {
    console.error(`[cms-worker] retention: nothing was kept of release ${row.release_number} of ${row.tenant_slug}`, error);
  }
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
    for (const row of rows) {
      if (row.asset_id === null) {
        await alertUnsettled(db, row);
        if (row.keep_entries) await keepEntries(db, row);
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
