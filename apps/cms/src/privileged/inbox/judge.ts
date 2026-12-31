import { createHash } from 'node:crypto';
import { structureOf, typeOf, type ImageType } from '../../editor/server/image-structure';
import { PHOTO_MAX_BYTES, type PhotoRefusal } from '../../lib/photo-request';

/**
 * The judging of a file that somebody without an account has sent (architecture §5.6; decision 120.2),
 * from its bytes, by our own reading of its structure: what it really is, its stored size and its hash.
 * **No image library is loaded here or by anything this imports, and a test holds that.**
 */
export type PhotoFacts = { mime: ImageType; bytes: number; width: number; height: number; sha256: string };
export type Judgement = { ok: true; facts: PhotoFacts } | { ok: false; reason: PhotoRefusal };

export const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export function judgePhoto(bytes: Uint8Array): Judgement {
  if (bytes.byteLength === 0 || bytes.byteLength > PHOTO_MAX_BYTES) return { ok: false, reason: 'size' };
  if (typeOf(bytes) === null) return { ok: false, reason: 'type' };
  const structure = structureOf(bytes);
  if (structure === null) return { ok: false, reason: 'unreadable' };
  return { ok: true, facts: { ...structure, bytes: bytes.byteLength, sha256: sha256Of(bytes) } };
}
