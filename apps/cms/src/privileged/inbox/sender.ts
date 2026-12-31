import 'server-only';
import { z } from 'zod';
import { cleanName } from '@/editor/upload';
import { linkKeyHash } from '@/lib/link-key';
import { PHOTO_MAX_BYTES, PHOTO_TYPES, SENDER_NAME_MAX, type PhotoArrival, type PhotoPlace, type PhotoRequestInfo } from '@/lib/photo-request';
import type { SupabaseClient } from '@/lib/supabase/types';
import { handleLinkPost, json, typedText } from '../link-post';
import { callRpc } from '../worker/rpc';
import { judgePlace, MEDIA_INBOX } from './judging';

/**
 * The photo request, the sender's side (MD-10; decision 120; architecture §8.1). The link's key is the
 * authorization, and the only one: no session is needed, read or looked at. It reads what is asked, gets a
 * place for a file with an address that writes that one file, and says that the file has arrived. The
 * database says at every request whether the link is open (`api.worker_photo_request`), and whatever the
 * reason it is not, and for a key there never was, the answer is the same, `ended`.
 *
 * **Nothing that was sent can be read back here:** no answer has a file, an address to read one, or what became
 * of one after it was let in. Neither the key nor a name is logged, and nothing records that a link was opened.
 */

export type SenderDeps = {
  /** The secret-key client (`createAdminClient`). */
  admin: SupabaseClient;
};

export const readRequest = (deps: SenderDeps, key: string): Promise<PhotoRequestInfo | null> =>
  callRpc<PhotoRequestInfo | null>(deps.admin, 'worker_photo_request', { p_key_hash: linkKeyHash(key) });

type Reserved = { result: 'reserved'; place: string; path: string } | { result: 'there'; place: string } | { result: 'closed' | 'full' | 'gone' };

/**
 * A place, and an address that writes its file and nothing else: for one exact path, all of it the server's
 * ids, never over a file that is there, for two hours. The place is counted before the address is made.
 */
export async function placePhoto(
  deps: SenderDeps,
  input: { key: string; name: string; fileName: string | null; place?: string },
): Promise<{ ok: true; place: PhotoPlace } | { ok: false; failure: 'ended' | 'full' | 'gone' }> {
  const reserved = await callRpc<Reserved>(deps.admin, 'worker_reserve_photo_place', {
    p_key_hash: linkKeyHash(input.key),
    p_place_id: input.place ?? null,
    p_sender_name: input.name,
    p_file_name: input.fileName,
  });
  if (reserved.result === 'there') return { ok: true, place: { place: reserved.place, url: null } };
  if (reserved.result !== 'reserved') return { ok: false, failure: reserved.result === 'closed' ? 'ended' : reserved.result };
  const { data, error } = await deps.admin.storage.from(MEDIA_INBOX).createSignedUploadUrl(reserved.path, { upsert: false });
  if (error || !data) throw error ?? new Error('createSignedUploadUrl: no address');
  return { ok: true, place: { place: reserved.place, url: data.signedUrl } };
}

// ---------------------------------------------------------------------------------------------
// HTTP

const ended = () => json(404, { error: 'ended' });
const handle = <T extends { key: string }>(req: Request, shape: z.ZodType<T>, act: (input: T) => Promise<Response>): Promise<Response> =>
  handleLinkPost(req, { shape, ended, log: 'cms-photo-request' }, act);

const keyShape = z.string().max(200);
const openShape = z.strictObject({ key: keyShape });
const placeShape = z.strictObject({
  key: keyShape,
  name: typedText(SENDER_NAME_MAX)
    .transform((name) => name.replace(/\s+/g, ' '))
    .pipe(z.string().min(1).max(SENDER_NAME_MAX)),
  file: z.strictObject({ name: z.string().max(1000), type: z.string().max(200), size: z.number().int().nonnegative() }),
  place: z.uuid().optional(),
});
const arrivedShape = z.strictObject({ key: keyShape, place: z.uuid() });

/** The file's own name, the last part of a path, as one line; null when nothing of it shows. */
const fileNameOf = (name: string): string | null => {
  const text = typedText(1000).parse(name.split(/[/\\]/).pop() ?? '');
  return text === '' ? null : cleanName(text);
};

/** POST `{ key }`: 200 with what is asked (`PhotoRequestInfo`), or 404 `ended`. */
export const handleRequestOpen = (req: Request, deps: () => SenderDeps): Promise<Response> =>
  handle(req, openShape, async ({ key }) => {
    const info = await readRequest(deps(), key);
    return info ? json(200, info) : ended();
  });

/**
 * POST `{ key, name, file: { name, type, size }, place? }`: 200 `PhotoPlace`, 404 `ended`, 409 `full` or `gone`, or 422
 * `type` or `size` for a file that says itself that it can't be taken. That is asked for the person's sake, and
 * before the link is, so it tells nothing of the link; what the file is, is judged when it has come. `place`: another
 * address for a place whose upload failed.
 */
export const handleRequestPlace = (req: Request, deps: () => SenderDeps): Promise<Response> =>
  handle(req, placeShape, async ({ key, name, file, place }) => {
    if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return json(422, { error: 'type' });
    if (file.size === 0 || file.size > PHOTO_MAX_BYTES) return json(422, { error: 'size' });
    const result = await placePhoto(deps(), { key, name, fileName: fileNameOf(file.name), place });
    if (result.ok) return json(200, result.place);
    return result.failure === 'ended' ? ended() : json(409, { error: result.failure });
  });

/** POST `{ key, place }`: 200 `PhotoArrival`, or 404 `ended`. */
export const handleRequestArrived = (req: Request, deps: () => SenderDeps): Promise<Response> =>
  handle(req, arrivedShape, async ({ key, place }) => {
    const arrival: PhotoArrival | null = await judgePlace(deps().admin, place, linkKeyHash(key));
    return arrival ? json(200, arrival) : ended();
  });
