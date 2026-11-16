// Reading a delivered release back from the `delivery` bucket (spec §7.2): a sweep's retry and its
// checks of entries published before a site was connected read what the tenant's sites serve.
import type { Bundle, Pointer } from '@litljomi/cms-sdk';
import type { ReleaseStorage } from './build-release';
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

/** The tenant's pointer (`current.json`), as its sites read it; throws when it is not the tenant's. */
export async function readPointer(storage: Pick<ReleaseStorage, 'download'>, tenantSlug: string): Promise<Pointer> {
  const path = deliveryPointerPath(tenantSlug);
  const pointer = parse<Pointer>(await storage.download(DELIVERY, path));
  if (pointer?.format !== 1 || pointer.tenant !== tenantSlug || !Number.isSafeInteger(pointer.release)) {
    throw new Error(`${path} is not a pointer of ${tenantSlug}`);
  }
  return pointer;
}
