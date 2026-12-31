import 'server-only';
import type { PhotoArrival } from '@/lib/photo-request';
import type { SupabaseClient } from '@/lib/supabase/types';
import { callRpc } from '../worker/rpc';
import { judgePhoto, type Judgement } from './judge';

/** The bucket of what strangers send: private, with no policy, so only the secret-key client reaches it (§5.6). */
export const MEDIA_INBOX = 'media-inbox';

/**
 * Deletes a settled place's file. A delete that fails is the sweep's to do again (./tend.ts), since no
 * place names the file any more, so it is logged and never thrown.
 */
export async function removeFromInbox(admin: SupabaseClient, path: string): Promise<void> {
  try {
    const { error } = await admin.storage.from(MEDIA_INBOX).remove([path]);
    if (error) console.error('[cms-photo-request] a file could not be deleted; the sweep will:', error.name);
  } catch (error) {
    console.error('[cms-photo-request] a file could not be deleted; the sweep will:', error instanceof Error ? error.name : 'unknown error');
  }
}

/**
 * How many callers may wait for the turn below while a file is fetched and judged; one more is told that the file
 * is looked at soon, and the sweep does it (./tend.ts).
 */
export const WAITING_TO_JUDGE = 8;
/** How long one file may take to fetch: one that hangs holds neither the turn nor the sweep longer than this. */
export const FETCH_MS = 60_000;

// One file at a time on this server instance, any tenant's and any link's: a file is held whole while it is
// judged, twice over, so forty places claimed together would be the instance's memory (§8.1). The turn is taken
// **before** the claim, so that waiting for it uses up neither the claim's five minutes nor one of its three.
let free: Promise<void> = Promise.resolve();
/** Callers in the line: the one whose file is being fetched and judged, and those that wait behind it. */
let inLine = 0;

/**
 * Runs `work` once no other file is being fetched and judged here; undefined, and nothing run, when too many wait
 * already. `always`: the sweep's, which waits however long the line is, so that a flood of callers on an instance
 * can't keep it from the files nobody else will judge.
 */
async function inTurn<T>(work: () => Promise<T>, always: boolean): Promise<T | undefined> {
  if (!always && inLine > WAITING_TO_JUDGE) return undefined;
  inLine += 1;
  const previous = free;
  let release!: () => void;
  free = new Promise((resolve) => (release = resolve));
  await previous;
  try {
    return await work();
  } finally {
    inLine -= 1;
    release();
  }
}

type Claim = { result: 'claimed'; claim: number; path: string } | { result: 'closed' | 'busy' | 'missing' | 'received' | 'refused' | 'gone' };

/**
 * Judges the file of a reserved place, once: for the person's page with their key's hash, for the sweep with
 * null. The database gives the claim, to one caller at a time and three times at most, so the bytes are
 * fetched no more often than that, and one file at a time on this instance (`inTurn`). A refused file is settled
 * first and deleted after. A file that can't be fetched, or whose claim ran out meanwhile, is left for the next.
 * Null: the link isn't open, **which is asked before the line is joined,** so that a key that opens nothing
 * takes nobody's place in it; the claim asks again. With too many waiting for the turn the answer is that the
 * file is looked at soon, with nothing claimed or fetched. `stillTime`, the sweep's: asked when its turn has
 * come, since the wait for it may have used up what the run had left.
 */
export async function judgePlace(admin: SupabaseClient, place: string, keyHash: string | null, stillTime?: () => boolean): Promise<PhotoArrival | null> {
  if (keyHash !== null && (await callRpc<unknown>(admin, 'worker_photo_request', { p_key_hash: keyHash })) === null) return null;
  const judged = await inTurn(async () => (stillTime && !stillTime() ? ({ result: 'pending' } as const) : judgeNow(admin, place, keyHash)), keyHash === null);
  return judged === undefined ? { result: 'pending' } : judged;
}

async function judgeNow(admin: SupabaseClient, place: string, keyHash: string | null): Promise<PhotoArrival | null> {
  const claimed = await callRpc<Claim>(admin, 'worker_claim_photo_judging', { p_place_id: place, p_key_hash: keyHash });
  if (claimed.result === 'closed') return null;
  if (claimed.result === 'busy') return { result: 'pending' };
  if (claimed.result === 'refused') return { result: 'refused', reason: null };
  if (claimed.result !== 'claimed') return { result: claimed.result };

  let judged: Judgement;
  try {
    const object = await admin.storage.from(MEDIA_INBOX).download(claimed.path, {}, { signal: AbortSignal.timeout(FETCH_MS) });
    if (object.error || !object.data) throw object.error ?? new Error('no data');
    judged = judgePhoto(new Uint8Array(await object.data.arrayBuffer()));
  } catch (error) {
    console.error('[cms-photo-request] a file could not be fetched to be judged:', error instanceof Error ? error.name : 'unknown error');
    return { result: 'pending' };
  }
  const facts = judged.ok ? judged.facts : null;
  const recorded = await callRpc<string>(admin, 'worker_record_photo_verdict', {
    p_place_id: place,
    p_claim: claimed.claim,
    p_mime: facts?.mime ?? null,
    p_bytes: facts?.bytes ?? null,
    p_width: facts?.width ?? null,
    p_height: facts?.height ?? null,
    p_sha256: facts?.sha256 ?? null,
  });
  if (recorded === 'waiting') return { result: 'received' };
  // The request was closed, or its days ran out, while the file was read: the link is not open, and says so as any such link.
  if (recorded === 'ended') return null;
  if (recorded === 'refused' && !judged.ok) {
    await removeFromInbox(admin, claimed.path);
    return { result: 'refused', reason: judged.reason };
  }
  return { result: 'pending' };
}
