// The sweep's part of the photo request with a fake client (inbox/tend.ts; architecture §5.6, §8.4). What is due is the
// database's (158_photo_request.test.sql), and real objects are photo-request.integration.test.ts's.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';
import { clearInbox, JUDGED_PER_SWEEP, judgeUnreported } from '../tend';

let names: string[];
let calls: [string, unknown][];
let removes: (paths: string[]) => { data: unknown[]; error: { message: string } | null };
const db = {
  rpc: async (fn: string, args: { p_limit?: number }) => {
    calls.push([fn, args]);
    if (fn === 'worker_inbox_orphans') return { data: names.slice(0, args.p_limit).map((name) => ({ name })), error: null };
    if (fn === 'worker_unreported_photos') return { data: names.map((place_id) => ({ place_id })), error: null };
    return { data: { result: 'busy' }, error: null };
  },
  storage: { from: (bucket: string) => ({ remove: async (paths: string[]) => (calls.push([`remove ${bucket}`, paths.length]), removes(paths)) }) },
} as unknown as SupabaseClient;

beforeEach(() => {
  names = Array.from({ length: 250 }, (_, i) => `t/r/${i}`);
  calls = [];
  removes = (paths) => {
    names = names.filter((name) => !paths.includes(name));
    return { data: paths, error: null };
  };
});
afterEach(() => vi.restoreAllMocks());

it('deletes every object no place names, a hundred at a time, until there is none', async () => {
  expect(await clearInbox(db)).toBe(250);
  expect(calls.filter(([fn]) => fn === 'remove media-inbox').map(([, count]) => count)).toEqual([100, 100, 50]);
});
it('stops, and says so, when Storage refuses or deletes nothing', async () => {
  removes = () => ({ data: [], error: { message: 'down' } });
  await expect(clearInbox(db)).rejects.toThrow('media-inbox remove(100): down');
  removes = () => ({ data: [], error: null });
  await expect(clearInbox(db)).rejects.toThrow('nothing was deleted');
  expect(calls.filter(([fn]) => fn === 'remove media-inbox')).toHaveLength(3);
});
it('goes on when another sweep has deleted a batch first', async () => {
  let first = true;
  const real = removes;
  removes = (paths) => {
    const done = real(paths);
    if (!first) return done;
    first = false;
    return { data: [], error: null };
  };
  expect(await clearInbox(db)).toBe(150);
});
it('judges a few unreported files, without a key, and begins none when little of the run is left', async () => {
  names = ['a', 'b'];
  await judgeUnreported(db, { runDeadline: Date.now() + 120_000 });
  expect(calls).toEqual([['worker_unreported_photos', { p_limit: JUDGED_PER_SWEEP }], ['worker_claim_photo_judging', { p_place_id: 'a', p_key_hash: null }], ['worker_claim_photo_judging', { p_place_id: 'b', p_key_hash: null }]]);
  calls = [];
  await judgeUnreported(db, { runDeadline: Date.now() + 59_000 });
  expect(calls).toHaveLength(1);
});
it('asks again when its turn has come, and claims nothing when the wait for it used up the run', async () => {
  names = ['a'];
  const start = Date.now();
  vi.spyOn(Date, 'now').mockReturnValueOnce(start).mockReturnValue(start + 100_000);
  await judgeUnreported(db, { runDeadline: start + 120_000 });
  expect(calls).toEqual([['worker_unreported_photos', { p_limit: JUDGED_PER_SWEEP }]]);
});
