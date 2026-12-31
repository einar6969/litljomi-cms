import 'server-only';
import { authOrError, type ApiResult } from '@/editor/server/entry-context';
import { featureEnabled } from '@/editor/server/feature-switch';
import { registerOriginal } from '@/editor/server/register-original';
import { cleanName, MEDIA_PRIVATE_BUCKET, safeFilename, type AcceptedMime } from '@/editor/upload';
import type { SupabaseClient } from '@/lib/supabase/types';
import type { MyTenant } from '@/lib/tenant';
import { sha256Of } from './judge';
import { MEDIA_INBOX, removeFromInbox } from './judging';

/**
 * The photo request, the editor's side of it (MD-10; decision 120; architecture §5.6, §8.1): the tray's
 * pictures, „Taka í safn“ and „Hafna“. `media-inbox` has no policy, so no editor's session reaches a file in
 * it, and what an editor may do there is done here, for them:
 *
 *   1. the session has been verified and the tenant resolved with it, active, by the entry (./tray-route.ts);
 *   2. the place is asked for with **the editor's own session**: the database answers only a member of an active
 *      tenant with the switch on, and only for a place of that tenant that waits;
 *   3. only then is the secret-key client created (`admin`, a factory), and it is given the one path that
 *      the place's own ids make.
 *
 * Nothing the browser sends reaches Storage but ids the database has shown to this editor.
 */
export type TrayDeps = {
  /** The editor's client: the publishable key and the editor's session. */
  editor: SupabaseClient;
  /** Creates the secret-key client (`createAdminClient`), called only after the checks pass. */
  admin: () => SupabaseClient;
};

/** How long a picture's address in the tray lives. */
export const TRAY_SECONDS = 300;
/**
 * How long a taking may go on before the file is registered. The claim holds for 300 s, and after them
 * somebody else may decline the photo: one that is still under way then must not put it in the library.
 */
const TAKE_MS = 240_000;

export type TrayFailure =
  /** auth: no session, or another's; error: anything that failed on the way, and may be tried again. */
  | 'auth'
  | 'error'
  /** The switch isn't on for the tenant, or the tenant isn't active any more. */
  | 'off'
  /** Somebody is taking it, or a taking was cut short: at most five minutes. */
  | 'busy'
  /** It doesn't wait any more: declined, expired or never there. */
  | 'gone'
  /** The file can't be a file of the library. It still waits, and can be declined. */
  | 'unusable';

type Refused = { ok: false; code: TrayFailure };
const refused = (code: TrayFailure): Refused => ({ ok: false, code });

const refusalOf = (result: ApiResult & { error: NonNullable<ApiResult['error']> }): Refused => {
  const message = result.error.code === 'P0001' ? result.error.message : undefined;
  if (message === 'feature_off' || message === 'tenant_inactive') return refused('off');
  return refused(message === 'not_found' ? 'gone' : authOrError(result));
};

/**
 * An address for each of the files that wait, for the editor's browser to draw: five minutes, for reading
 * one path. One that doesn't wait in this tenant is left out, whatever the reason.
 */
export async function trayAddresses(deps: TrayDeps, tenant: MyTenant, placeIds: readonly string[]): Promise<{ ok: true; urls: Record<string, string> } | Refused> {
  if (!(await featureEnabled(deps.editor, 'photo_request', tenant.id))) return refused('off');
  const waiting = await deps.editor.from('photo_inbox_list').select('id, request_id').eq('tenant_id', tenant.id).in('id', [...placeIds]);
  if (waiting.error) return refusalOf(waiting);
  const places = new Map(((waiting.data ?? []) as { id: string; request_id: string }[]).map((row) => [`${tenant.id}/${row.request_id}/${row.id}`, row.id]));
  if (places.size === 0) return { ok: true, urls: {} };
  const { data, error } = await deps.admin().storage.from(MEDIA_INBOX).createSignedUrls([...places.keys()], TRAY_SECONDS);
  if (error || !data) return refused('error');
  const urls: Record<string, string> = {};
  for (const signed of data) {
    const id = signed.path === null ? undefined : places.get(signed.path);
    if (id !== undefined && !signed.error && signed.signedUrl) urls[id] = signed.signedUrl;
  }
  return { ok: true, urls };
}

type Claim = { result: 'claimed'; claim: number; path: string; file_name: string | null; mime: AcceptedMime; sha256: string } | { result: 'busy' | 'taken' | 'gone' };

/** A file taken into the library: its id there, and the alt text its own metadata carried (null as well when an earlier attempt had registered it). */
export type TakeResult = { ok: true; assetId: string; defaultAlt: string | null } | Refused;

/**
 * „Taka í safn“: the photo becomes a file of the library, with the place's id, by the way every upload has.
 * Its bytes are read here and are the ones that were judged, by their hash. They are written to `media-private`
 * **with the editor's own session, under the policy there is,** where an upload of the same name would be, and
 * registered by the same code (`registerOriginal`), which reads and judges them anew. An attempt that was cut
 * short has left the same file at the same path under the same id, so the next goes on from there, and there
 * is never a second. The place is settled when the library has the file, which the database checks; then the
 * file in the tray is deleted. What fails before that gives the place back to wait.
 */
export async function takePhoto(deps: TrayDeps, tenant: MyTenant, placeId: string): Promise<TakeResult> {
  const { editor } = deps;
  const claimed = await editor.rpc('claim_photo', { p_tenant_id: tenant.id, p_place_id: placeId });
  if (claimed.error) return refusalOf(claimed);
  const claim = claimed.data as Claim;
  if (claim.result === 'taken') return { ok: true, assetId: placeId, defaultAlt: null };
  if (claim.result !== 'claimed') return refused(claim.result);

  const began = Date.now();
  const finish = (taken: boolean) => editor.rpc('finish_photo', { p_place_id: placeId, p_claim: claim.claim, p_taken: taken });
  const giveBack = async (code: TrayFailure): Promise<Refused> => {
    // Not given back, it is busy until the claim's five minutes are over, and no more than that.
    await Promise.resolve(finish(false)).catch(() => null);
    return refused(code);
  };
  try {
    const admin = deps.admin();
    const object = await admin.storage.from(MEDIA_INBOX).download(claim.path);
    if (object.error || !object.data) return await giveBack('error');
    const bytes = new Uint8Array(await object.data.arrayBuffer());
    if (sha256Of(bytes) !== claim.sha256) return await giveBack('unusable');

    const filename = safeFilename(claim.file_name ?? '', claim.mime);
    const path = `${tenant.id}/${placeId}/${filename}`;
    // Refused when an earlier attempt has put it there, which is as good. Any other failure shows in the next step, which reads it back.
    await editor.storage.from(MEDIA_PRIVATE_BUCKET).upload(path, bytes, { contentType: claim.mime, upsert: false });
    if (Date.now() - began > TAKE_MS) return await giveBack('error');
    const registered = await registerOriginal(editor, tenant, { assetId: placeId, path, filename, name: claim.file_name === null ? null : cleanName(claim.file_name) });
    if (!registered.ok && registered.code !== 'error') return await giveBack(registered.code === 'auth' ? 'auth' : 'unusable');

    // `error` too: an earlier attempt that was cut short has registered it, and the database knows.
    const settled = await finish(true);
    if (settled.error) return await giveBack(registered.ok ? authOrError(settled) : 'error');
    // False: the claim is no longer this attempt's, so the place is another's to settle, and its file is not this one's to delete.
    if (settled.data !== true) return refused('busy');
    await removeFromInbox(admin, claim.path);
    return { ok: true, assetId: placeId, defaultAlt: registered.ok ? registered.defaultAlt : null };
  } catch (error) {
    console.error('[cms-photo-request] a photo was not taken:', error instanceof Error ? error.name : 'unknown error');
    return giveBack('error');
  }
}

/** „Hafna“. `taken`: an earlier attempt had put the file in the library, so it was taken and not declined. */
export type DeclineResult = { ok: true; taken: boolean } | Refused;

/** Settles the place and deletes its file at once, which no policy lets an editor do. */
export async function declinePhoto(deps: TrayDeps, tenant: MyTenant, placeId: string): Promise<DeclineResult> {
  const declined = await deps.editor.rpc('decline_photo', { p_tenant_id: tenant.id, p_place_id: placeId });
  if (declined.error) return refusalOf(declined);
  const answer = declined.data as { result: 'declined' | 'taken'; path: string } | { result: 'busy' | 'gone' };
  if (!('path' in answer)) return refused(answer.result);
  await removeFromInbox(deps.admin(), answer.path);
  return { ok: true, taken: answer.result === 'taken' };
}
