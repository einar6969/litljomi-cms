// Reading a delivered release back from the `delivery` bucket (spec §7.2): a sweep's retry and its
// checks of entries published before a site was connected read what the tenant's sites serve.
// The release before it may be deleted (decision 107; migration 20261220150000_retention_expiry): what
// a check may see of it is kept on the release (releaseEntries) and read back here (readPrevious).
import type { Bundle, Pointer } from '@litljomi/cms-sdk';
import type { SupabaseClient } from '../../lib/supabase/types';
import type { ReleaseStorage } from './build-release';
import type { StoredWithdrawal } from './deliver';
import type { PreviousRelease, ReleaseEntries } from './live-targets';
import { isMissingFunction } from './proofs';
import { callRpc } from './rpc';
import { deliveryPointerPath } from './storage-paths';

const DELIVERY = 'delivery';

const parse = <T>(bytes: Uint8Array): T => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as T;

/** The bundle at `path`, checked to be release `release` (null: any) of the tenant; throws otherwise. */
export async function readBundle(storage: Pick<ReleaseStorage, 'download'>, path: string, tenantSlug: string, release: number | null): Promise<Bundle> {
  const bundle = parse<Bundle>(await storage.download(DELIVERY, path));
  if (bundle?.format !== 1 || bundle.tenant !== tenantSlug || (release !== null && bundle.release !== release)) {
    throw new Error(`bundle ${path} is not release ${String(release)} of ${tenantSlug}`);
  }
  return bundle;
}

/** What is kept of a bundle once it is deleted: all a module's checks can see of a release (live-targets.ts). */
export const releaseEntries = (bundle: Bundle): ReleaseEntries => ({
  entries: Object.fromEntries(Object.entries(bundle.entries).map(([type, list]) => [type, list.map(({ id, slug, sortAt }) => ({ id, slug, sortAt }))])),
});

/** The withdrawals a delivery stored when it was first made (W1): the ones its site has not confirmed, and the entries it has. */
export type StoredWithdrawals = { withdrawals: StoredWithdrawal[]; withdrawn: string[] };

export type Previous = {
  previous: PreviousRelease | null;
  /** By site id, only when the previous release is `gone`: what the release's deliveries stored of its withdrawals. */
  stored?: ReadonlyMap<string, StoredWithdrawals>;
};

/**
 * The delivered release before `releaseId`, for its checks: the bundle at `path`, when the database
 * gave one. Without a path there was none, or its bundle is deleted (or about to be): the database says
 * which, with what was kept (api.worker_previous_entries). A bundle that can't be read is thrown.
 */
export async function readPrevious(
  db: SupabaseClient,
  storage: Pick<ReleaseStorage, 'download'>,
  releaseId: string,
  path: string | null,
  tenantSlug: string,
): Promise<Previous> {
  if (path !== null) return { previous: await readBundle(storage, path, tenantSlug, null) };
  let rows: Array<{ entries: ReleaseEntries['entries'] | null; withdrawals: Record<string, StoredWithdrawals> }> | null;
  try {
    rows = await callRpc(db, 'worker_previous_entries', { p_release_id: releaseId });
  } catch (error) {
    // A database that has no such function deletes no such bundle either: there was none.
    if (isMissingFunction(error)) return { previous: null };
    throw error;
  }
  const known = rows?.[0];
  if (!known) return { previous: null };
  if (known.entries !== null) return { previous: { entries: known.entries } };
  return { previous: 'gone', stored: new Map(Object.entries(known.withdrawals)) };
}

/** The tenant's pointer (`current.json`), as its sites read it; throws when it is not the tenant's. */
export async function readPointer(storage: Pick<ReleaseStorage, 'download'>, tenantSlug: string): Promise<Pointer> {
  const path = deliveryPointerPath(tenantSlug);
  const pointer = parse<Pointer>(await storage.download(DELIVERY, path));
  if (pointer?.format !== 1 || pointer.tenant !== tenantSlug || !Number.isSafeInteger(pointer.release)) {
    throw new Error(`${path} is not a pointer of ${tenantSlug}`);
  }
  return pointer;
}
