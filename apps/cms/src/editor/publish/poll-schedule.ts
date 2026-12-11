/**
 * When the publish panel reads the entry's status next (Phase 5, P1:
 * docs-1.0:docs/plans/2026-12-04-phase5-plan.md §5). Pure: the panel passes the times, and tests pass their own.
 *
 * - After a request this panel sent: nothing before FAST_FROM_MS (a publish takes longer on the
 *   server), then every FAST_POLL_MS until FAST_UNTIL_MS, every POLL_MS until SLOW_FROM_MS, then
 *   every SLOW_POLL_MS.
 * - Otherwise (the page opened on a state that is not final): every POLL_MS for SLOW_FROM_MS from
 *   when the panel began reading, then every SLOW_POLL_MS.
 * - After a failed read: FAILURE_BACKOFF_MS by the number of failures in a row (the last value
 *   repeats), so a struggling database is not read every half second (R11).
 */
export const FAST_FROM_MS = 2_500;
export const FAST_POLL_MS = 500;
export const FAST_UNTIL_MS = 15_000;
export const POLL_MS = 2_000;
export const SLOW_FROM_MS = 60_000;
export const SLOW_POLL_MS = 5_000;
export const FAILURE_BACKOFF_MS = [4_000, 8_000, 16_000, 30_000] as const;

export type PollClock = {
  /** Now, in ms (Date.now()). */
  now: number;
  /** When this panel's own request was answered, or null when there is none in flight. */
  requestedAt: number | null;
  /** When this run of reads began. */
  startedAt: number;
  /** Failed reads in a row (0 after a read that answered). */
  failures: number;
};

/** The delay, in ms, before the next read. */
export function nextPollDelay({ now, requestedAt, startedAt, failures }: PollClock): number {
  if (failures > 0) return FAILURE_BACKOFF_MS[Math.min(failures, FAILURE_BACKOFF_MS.length) - 1]!;
  if (requestedAt !== null) {
    const since = Math.max(0, now - requestedAt);
    if (since < FAST_FROM_MS) return FAST_FROM_MS - since;
    if (since < FAST_UNTIL_MS) return FAST_POLL_MS;
    if (since < SLOW_FROM_MS) return POLL_MS;
    return SLOW_POLL_MS;
  }
  return Math.max(0, now - startedAt) < SLOW_FROM_MS ? POLL_MS : SLOW_POLL_MS;
}
