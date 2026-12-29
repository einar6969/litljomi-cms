// The one helper that writes the friction record: after the answer, with a kind and a reason, and
// silent whatever comes of it.
import { beforeEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@/lib/supabase/types';

const state = vi.hoisted(() => ({ after: [] as (() => Promise<void>)[], outside: false }));
vi.mock('next/server', () => ({
  after: (fn: () => Promise<void>) => {
    if (state.outside) throw new Error('`after` was called outside a request scope');
    state.after.push(fn);
  },
}));
const { recordFriction } = await import('../friction');

const abortSignal = vi.fn(async (_signal: AbortSignal): Promise<unknown> => ({ error: null }));
const rpc = vi.fn((_name: string, _args: unknown) => ({ abortSignal }));
const client = { rpc } as unknown as SupabaseClient;
const logs = (['log', 'warn', 'error', 'info'] as const).map((level) => vi.spyOn(console, level));

beforeEach(() => {
  state.after = [];
  state.outside = false;
  vi.clearAllMocks();
});

it('calls the database after the answer, with the kind and the reason and a limit on its time', async () => {
  recordFriction(client, 'search_empty', 'none');
  expect(rpc).not.toHaveBeenCalled();
  await state.after[0]!();
  expect(rpc.mock.calls).toEqual([['record_friction', { p_kind: 'search_empty', p_reason: 'none' }]]);
  expect(abortSignal.mock.calls[0]![0]).toBeInstanceOf(AbortSignal);
});

it('never throws and logs nothing: a refusal, a failed call, no request', async () => {
  abortSignal.mockResolvedValueOnce({ error: { code: '42501', message: 'permission denied' } });
  recordFriction(client, 'page_error', 'page');
  await expect(state.after[0]!()).resolves.toBeUndefined();
  abortSignal.mockRejectedValueOnce(new Error('timeout'));
  recordFriction(client, 'page_error', 'page');
  await expect(state.after[1]!()).resolves.toBeUndefined();
  state.outside = true;
  expect(() => recordFriction(client, 'page_error', 'page')).not.toThrow();
  for (const log of logs) expect(log).not.toHaveBeenCalled();
});
