'use client';

import { useEffect, useRef, useState } from 'react';
import { nextPollDelay } from '../publish/poll-schedule';

/** How often a state that is late (a problem) is read again: it may still arrive, but rarely soon. */
export const LATE_POLL_MS = 30_000;

/** Whether to read again: soon (on the publish panel's schedule), seldom (`LATE_POLL_MS`), or not at all. */
export type PollPace = 'soon' | 'seldom' | false;

/**
 * Reads a state again and again while `pace` says so, as the publish panel reads an entry's (Phase 5,
 * P1; editor/publish/use-publication.ts): one read at a time, the next scheduled only once the last
 * has answered, never while the tab is hidden (a hidden tab reads once it is shown), backing off after
 * failed reads, and fast just after `run` changed (a save of this page's), slower later. A run that
 * was replaced (a new `run`, a new `initial` or `key`, the page gone) applies nothing it reads.
 *
 * `run` 0 is the page as it opened: it reads at once only when `pace(initial)` asks for it.
 * A new `initial` (by identity: the server read the page again) is taken over as the page's, and
 * so is it when `key` changes (another file): what an earlier run read is dropped, read or in flight,
 * and `pace` decides afresh, reading at once when the new value asks for it. A failed read keeps the
 * last value, and `failed` says so; nothing is claimed from it.
 */
export function usePolled<T>(
  read: () => Promise<T>,
  { run, initial, pace, key = '' }: { run: number; initial: T; pace: (value: T) => PollPace; key?: string },
): { value: T; failed: boolean } {
  const [source, setSource] = useState<{ initial: T; key: string }>({ initial, key });
  const [value, setValue] = useState<T>(initial);
  const [failed, setFailed] = useState(false);
  const [epoch, setEpoch] = useState(0);
  if (source.initial !== initial || source.key !== key) {
    setSource({ initial, key });
    setValue(initial);
    setFailed(false);
    setEpoch((n) => n + 1);
  }
  const readRef = useRef(read);
  readRef.current = read;
  const paceRef = useRef(pace);
  paceRef.current = pace;
  const valueRef = useRef(value);
  valueRef.current = value;
  // The run the loop below was last started for: a new one is a save's, read on the save's schedule.
  const startedRun = useRef(0);

  useEffect(() => {
    const saved = run !== startedRun.current;
    startedRun.current = run;
    if (!saved && paceRef.current(valueRef.current) === false) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let parked = false;
    let failures = 0;
    const startedAt = Date.now();
    const requestedAt = saved ? startedAt : null;
    const hidden = () => document.visibilityState === 'hidden';
    // `first`: the read just after a save, made whatever the state before it said.
    const schedule = (latest: T, first = false) => {
      const p = first ? 'soon' : paceRef.current(latest);
      if (p === false && failures === 0) return;
      if (hidden()) {
        parked = true;
        return;
      }
      const delay = failures === 0 && p === 'seldom' ? LATE_POLL_MS : nextPollDelay({ now: Date.now(), requestedAt, startedAt, failures });
      timer = setTimeout(() => {
        timer = undefined;
        if (hidden()) parked = true;
        else void tick();
      }, delay);
    };
    const onVisibility = () => {
      if (cancelled || !parked || hidden()) return;
      parked = false;
      void tick();
    };
    const tick = async () => {
      let next: T | undefined;
      let ok = true;
      try {
        next = await readRef.current();
      } catch {
        ok = false;
      }
      if (cancelled) return;
      setFailed(!ok);
      failures = ok ? 0 : failures + 1;
      const latest = ok ? (next as T) : valueRef.current;
      if (ok) {
        valueRef.current = latest;
        setValue(latest);
      }
      schedule(latest);
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (hidden()) parked = true;
    // Just after a save the first read waits as the publish panel's does (nothing is on its way yet).
    else if (saved) schedule(valueRef.current, true);
    else void tick();
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [run, epoch]);

  return { value, failed };
}
