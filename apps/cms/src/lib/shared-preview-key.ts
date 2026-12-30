import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { SHARED_PREVIEW_KEY } from './shared-preview';

/**
 * The key of a shared preview (architecture §7.5): 32 random bytes, given to the editor once, in the
 * address they copy. The database holds its SHA-256 and nothing the key can be made from; a key of 256
 * random bits needs no slow hash. Never logged.
 */
export function newSharedPreviewKey(): { key: string; hash: string } {
  const key = randomBytes(32).toString('base64url');
  return { key, hash: sharedPreviewKeyHash(key) };
}

/** Of a key of the right shape (`SHARED_PREVIEW_KEY`); anything else belongs to no link. */
export function sharedPreviewKeyHash(key: string): string {
  if (!SHARED_PREVIEW_KEY.test(key)) throw new Error('not a key of a shared preview');
  return createHash('sha256').update(key, 'utf8').digest('hex');
}
