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

type Claim = { result: 'claimed'; claim: number; path: string } | { result: 'closed' | 'busy' | 'missing' | 'received' | 'refused' | 'gone' };

/**
 * Judges the file of a reserved place, once: for the person's page with their key's hash, for the sweep with
 * null. The database gives the claim, to one caller at a time and three times at most, so the bytes are
 * fetched no more often than that. A refused file is settled first and deleted after. A file that can't be
 * fetched, or whose claim ran out meanwhile, is left for the next. Null: the link isn't open.
 */
export async function judgePlace(admin: SupabaseClient, place: string, keyHash: string | null): Promise<PhotoArrival | null> {
  const claimed = await callRpc<Claim>(admin, 'worker_claim_photo_judging', { p_place_id: place, p_key_hash: keyHash });
  if (claimed.result === 'closed') return null;
  if (claimed.result === 'busy') return { result: 'pending' };
  if (claimed.result === 'refused') return { result: 'refused', reason: null };
  if (claimed.result !== 'claimed') return { result: claimed.result };

  let judged: Judgement;
  try {
    const object = await admin.storage.from(MEDIA_INBOX).download(claimed.path);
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
  if (recorded === 'refused' && !judged.ok) {
    await removeFromInbox(admin, claimed.path);
    return { result: 'refused', reason: judged.reason };
  }
  return { result: 'pending' };
}
