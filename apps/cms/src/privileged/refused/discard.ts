import 'server-only';
import { supportsSvg } from '@litljomi/cms-schema';
import { typeOf } from '@/editor/server/image-structure';
import { isSvgPath, MEDIA_PRIVATE_BUCKET, SAFE_FILENAME } from '@/editor/upload';
import { looksLikePdf } from '@/lib/public-pdf';
import type { SupabaseClient } from '@/lib/supabase/types';
import { readSvg } from '@/lib/svg';
import type { MyTenant } from '@/lib/tenant';
import { getModule } from '@/modules/registry';

export type DiscardDeps = {
  /** The editor's client: the publishable key and the editor's session. */
  editor: SupabaseClient;
  /** Creates the secret-key client (`createAdminClient`), called only after the checks pass. */
  admin: () => SupabaseClient;
};

/** `kept`: it is not this function's to remove, or there is nothing there. */
export type Discarded = 'removed' | 'kept';

/** Whether an upload may not stay: an SVG the reader refuses or the tenant doesn't take, or bytes of no kind the library has. */
function refused(tenant: MyTenant, filename: string, bytes: Uint8Array): boolean {
  if (isSvgPath(filename)) return !supportsSvg(getModule(tenant.slug) ?? { types: [] }) || !readSvg(bytes).ok;
  return typeOf(bytes) === null && !looksLikePdf(bytes);
}

/**
 * Removes one upload that was refused and could run if it were opened (§5.6; decision 122.7), which no
 * policy lets an editor do: with a right to delete, a member could change a file between its reading and
 * its registration. So it is done here, and **nothing the caller says is taken for a reason:**
 *
 *   1. the entry (./discard-route.ts) has verified the session and resolved the active tenant with it, and the
 *      path is made of that tenant's id, a canonical file id and a safe name, so it is in no other tenant's folder;
 *   2. no file of the library has the id, the trash included, asked with the editor's own session;
 *   3. the object is read again here, and removed only if it is refused here too.
 *
 * Throws when Storage or the database fails; the sweep then removes the object after a day, as any that no file names.
 */
export async function discardRefused(deps: DiscardDeps, tenant: MyTenant, assetId: string, filename: string): Promise<Discarded> {
  if (!SAFE_FILENAME.test(filename)) return 'kept';
  const registered = await deps.editor.from('asset_list').select('id').eq('id', assetId).maybeSingle();
  if (registered.error) throw new Error(`asset_list: ${registered.error.code}`);
  if (registered.data !== null) return 'kept';
  const path = `${tenant.id}/${assetId}/${filename}`;
  const bucket = deps.admin().storage.from(MEDIA_PRIVATE_BUCKET);
  const object = await bucket.download(path);
  if (object.error || !object.data) return 'kept';
  if (!refused(tenant, filename, new Uint8Array(await object.data.arrayBuffer()))) return 'kept';
  const { error } = await bucket.remove([path]);
  if (error) throw new Error(`media-private remove: ${error.message}`);
  return 'removed';
}
