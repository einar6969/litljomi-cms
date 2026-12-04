import { describe, expect, it } from 'vitest';
import { FAILURE_BACKOFF_MS, FAST_FROM_MS, FAST_POLL_MS, FAST_UNTIL_MS, nextPollDelay, POLL_MS, SLOW_FROM_MS, SLOW_POLL_MS } from '../publish/poll-schedule';

const T = 1_000_000;
const after = (sinceRequest: number, failures = 0) => nextPollDelay({ now: T + sinceRequest, requestedAt: T, startedAt: T, failures });
const onLoad = (sinceStart: number) => nextPollDelay({ now: T + sinceStart, requestedAt: null, startedAt: T, failures: 0 });

describe('nextPollDelay', () => {
  it('after a request: waits until FAST_FROM_MS, whenever it is asked', () => {
    expect(after(0)).toBe(FAST_FROM_MS);
    expect(after(800)).toBe(FAST_FROM_MS - 800);
    expect(after(FAST_FROM_MS - 1)).toBe(1);
  });

  it('after a request: fast until FAST_UNTIL_MS, then POLL_MS until SLOW_FROM_MS, then SLOW_POLL_MS', () => {
    expect(after(FAST_FROM_MS)).toBe(FAST_POLL_MS);
    expect(after(FAST_UNTIL_MS - 1)).toBe(FAST_POLL_MS);
    expect(after(FAST_UNTIL_MS)).toBe(POLL_MS);
    expect(after(SLOW_FROM_MS - 1)).toBe(POLL_MS);
    expect(after(SLOW_FROM_MS)).toBe(SLOW_POLL_MS);
    expect(after(24 * 3_600_000)).toBe(SLOW_POLL_MS);
  });

  it('a clock that went backwards counts as no time since the request', () => {
    expect(after(-5_000)).toBe(FAST_FROM_MS);
  });

  it('without a request of its own: POLL_MS for SLOW_FROM_MS, then SLOW_POLL_MS', () => {
    expect(onLoad(0)).toBe(POLL_MS);
    expect(onLoad(SLOW_FROM_MS - 1)).toBe(POLL_MS);
    expect(onLoad(SLOW_FROM_MS)).toBe(SLOW_POLL_MS);
  });

  it('after failed reads: the backoff by failures in a row, the last value repeating, before any schedule', () => {
    expect(after(FAST_FROM_MS, 1)).toBe(FAILURE_BACKOFF_MS[0]);
    expect(after(FAST_FROM_MS, 2)).toBe(FAILURE_BACKOFF_MS[1]);
    expect(after(FAST_FROM_MS, 3)).toBe(FAILURE_BACKOFF_MS[2]);
    expect(after(FAST_FROM_MS, 4)).toBe(FAILURE_BACKOFF_MS[3]);
    expect(after(FAST_FROM_MS, 40)).toBe(FAILURE_BACKOFF_MS[3]);
    expect(nextPollDelay({ now: T, requestedAt: null, startedAt: T, failures: 1 })).toBe(FAILURE_BACKOFF_MS[0]);
  });

  it('the schedule is ordered as the plan states', () => {
    expect(FAST_POLL_MS).toBeLessThan(POLL_MS);
    expect(POLL_MS).toBeLessThan(SLOW_POLL_MS);
    expect(FAST_FROM_MS).toBeLessThan(FAST_UNTIL_MS);
    expect(FAST_UNTIL_MS).toBeLessThan(SLOW_FROM_MS);
  });
});
