import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { LINK_KEY } from './link';

/**
 * The key of a link for somebody without an account (architecture §7.5, §8.1): 32 random bytes, given to
 * the editor once, in the address they copy. The database holds its SHA-256 and nothing the key can be
 * made from; a key of 256 random bits needs no slow hash. Never logged.
 */
export function newLinkKey(): { key: string; hash: string } {
  const key = randomBytes(32).toString('base64url');
  return { key, hash: linkKeyHash(key) };
}

/** Of a key of the right shape (`LINK_KEY`); anything else belongs to no link. */
export function linkKeyHash(key: string): string {
  if (!LINK_KEY.test(key)) throw new Error('not a key of a link');
  return createHash('sha256').update(key, 'utf8').digest('hex');
}
