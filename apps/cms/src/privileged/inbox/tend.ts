// The sweep's part of the photo request (MD-10; decision 120; architecture §5.6, §8.4). It runs whatever the
// switch or the tenant's status says: a file that was sent goes when it should, also from a site that is
// suspended or no longer has the feature.
import type { SupabaseClient } from '../../lib/supabase/types';
import { callRpc } from '../worker/rpc';
import { judgePlace, MEDIA_INBOX } from './judging';

/** Files nobody reported that are judged per sweep at most, one after another: each is fetched whole. */
export const JUDGED_PER_SWEEP = 5;
/** None is begun with less of the run left than this: the deliveries' own time comes first. */
const JUDGE_MARGIN_MS = 60_000;
/** Objects deleted at a time (one Storage batch), and batches per sweep: more than ten requests' files in each of ten tenants. */
const ORPHANS_PER_BATCH = 100;
const BATCHES_PER_SWEEP = 40;

/** Closes what is over and settles what has had its time, by the database's clock (`api.worker_tend_photo_requests`). */
export const tendRequests = (db: SupabaseClient): Promise<unknown> => callRpc(db, 'worker_tend_photo_requests', {});

/** Judges files whose page was closed before it said that they had arrived. One that can't be fetched is tried again by a later sweep. */
export async function judgeUnreported(db: SupabaseClient, options: { runDeadline?: number } = {}): Promise<void> {
  const rows = (await callRpc<{ place_id: string }[] | null>(db, 'worker_unreported_photos', { p_limit: JUDGED_PER_SWEEP })) ?? [];
  const stillTime = () => options.runDeadline === undefined || options.runDeadline - Date.now() >= JUDGE_MARGIN_MS;
  for (const { place_id } of rows) {
    if (!stillTime()) return;
    // Asked again when its turn has come: the page's own judgings share the line (./judging.ts).
    await judgePlace(db, place_id, null, stillTime);
  }
}

/**
 * Deletes every object in the bucket that no reserved or waiting place names, by the bucket's own list
 * (`api.worker_inbox_orphans`): what an earlier delete left, and what came on an address after its place was
 * settled, since an address can't be taken back. Returns how many. A failure is thrown; what is left is the next sweep's.
 */
export async function clearInbox(db: SupabaseClient): Promise<number> {
  let removed = 0;
  let idle = 0;
  for (let batch = 0; batch < BATCHES_PER_SWEEP; batch++) {
    const names = ((await callRpc<{ name: string }[] | null>(db, 'worker_inbox_orphans', { p_limit: ORPHANS_PER_BATCH })) ?? []).map((row) => row.name);
    if (names.length === 0) break;
    const { data, error } = await db.storage.from(MEDIA_INBOX).remove(names);
    if (error) throw new Error(`${MEDIA_INBOX} remove(${names.length}): ${error.message}`, { cause: error });
    const count = (data ?? []).length;
    // Another sweep may have deleted them first: then the list is shorter now. If it isn't, it never will be.
    if (count === 0 && ++idle === 2) throw new Error(`${MEDIA_INBOX} remove(${names.length}): nothing was deleted`);
    if (count > 0) idle = 0;
    removed += count;
  }
  return removed;
}
