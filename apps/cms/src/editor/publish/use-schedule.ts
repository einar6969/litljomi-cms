'use client';

import { useEffect, useRef, useState } from 'react';
import { scheduleUnpublishAction, unscheduleUnpublishAction, type ScheduleError } from '@/app/(editor)/t/[tenant]/publish-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { usePolled } from '../media/use-polled';
import { aheadTime, isDue, SCHEDULE_COLUMNS, scheduleOf, toTheMinute, type Schedule, type ScheduleRow } from './schedule';
import type { Publication } from './use-publication';

const s = t.publish.schedule;

const WORDS: Record<ScheduleError, string> = {
  invalid: s.empty,
  past: s.past,
  far: s.far,
  off: s.off,
  auth: t.editor.signedOut,
  tenant_inactive: t.tenant.inactiveBody,
  not_published: t.publish.notPublished,
  error: s.failed,
};

export type Scheduling = {
  /** An editor may set a time: the switch `scheduled_withdrawal` is on for the tenant. */
  offered: boolean;
  /** The time that waits; null for none, undefined while it is not known (it could not be read). */
  waiting: Schedule | null | undefined;
  /** Being set or cancelled. */
  busy: boolean;
  /** Sets the time, or replaces the one there is. Null when it is set, else what to say. */
  set: (at: string) => Promise<string | null>;
  cancel: () => Promise<void>;
  /** Why the last cancelling did not go through. */
  problem: string | null;
  /** What was just done, for a screen reader. */
  said: string;
};

/** What waits for the entry now, read with the editor's own session (RLS). */
async function loadSchedule(entryId: string, tenantId: string): Promise<Schedule | null> {
  const { data, error } = await createBrowserEditorClient().from('entry_schedule_list').select(SCHEDULE_COLUMNS).eq('tenant_id', tenantId).eq('entry_id', entryId).eq('action', 'unpublish').maybeSingle();
  if (error) throw new Error(`entry_schedule_list: ${error.code}`);
  return data ? scheduleOf(data as ScheduleRow) : null;
}

/** The entry's requests the sweep made because their set time had come (`api.scheduled_request_list`), for the history. */
export async function loadSetAhead(entryId: string): Promise<ReadonlySet<string>> {
  const { data, error } = await createBrowserEditorClient().from('scheduled_request_list').select('request_id').eq('entry_id', entryId);
  if (error) throw new Error(`scheduled_request_list: ${error.code}`);
  return new Set(((data ?? []) as { request_id: string }[]).map((row) => row.request_id));
}

/** The dialog the time was set in closes first: a region behind an open one is not read out. */
const SAY_AFTER_MS = 400;

/** The site's day, which begins at midnight UTC all year (lib/icelandic-date.ts). */
const DAY_MS = 86_400_000;

/** Whether the time has come, by this browser's clock. The page is drawn again when it does, and at each midnight on the way, for „á morgun“ is then „í dag“. */
function useDue(at: string | null): boolean {
  const [, tick] = useState(0);
  const due = at !== null && isDue(at, new Date());
  useEffect(() => {
    if (at === null || due) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      const left = Math.min(Date.parse(at) - Date.now(), DAY_MS - (Date.now() % DAY_MS));
      timer = setTimeout(() => {
        tick((n) => n + 1);
        if (Date.now() < Date.parse(at)) wait();
      }, Math.max(left, 0) + 1);
    };
    wait();
    return () => clearTimeout(timer);
  }, [at, due]);
  return due;
}

/**
 * The time set for an entry to leave its site (decision 113.1), for the page that shows it: what waits, setting
 * it and cancelling it. The database holds it, and makes the request when the time comes.
 *
 * **When the time comes** on an open page, what waits is read again until it is gone, and the entry's state
 * with it: from then on the request says what becomes of it, as it does of one asked for here. An entry that
 * leaves the site in any other way takes the time with it (the database's trigger), and so does this.
 */
export function useSchedule({
  entryId,
  tenantId,
  offered,
  initial,
  publication,
  schedule = scheduleUnpublishAction,
  unschedule = unscheduleUnpublishAction,
  load = loadSchedule,
}: {
  entryId: string | null;
  tenantId: string;
  offered: boolean;
  initial: Schedule | null | undefined;
  publication: Pick<Publication, 'published' | 'readAgain'>;
  schedule?: typeof scheduleUnpublishAction;
  unschedule?: typeof unscheduleUnpublishAction;
  load?: typeof loadSchedule;
}): Scheduling {
  const [waiting, setWaiting] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const { published, readAgain } = publication;

  const wasPublished = useRef(published);
  useEffect(() => {
    if (wasPublished.current && !published) setWaiting(null);
    wasPublished.current = published;
  }, [published]);

  const at = waiting?.at ?? null;
  const due = useDue(at);
  const { value: found } = usePolled<Schedule | null | undefined>(async () => (entryId === null ? null : load(entryId, tenantId)), {
    run: 0,
    initial: waiting,
    pace: (known) => (due && known && isDue(known.at, new Date()) ? 'soon' : false),
    key: `${at}:${due}`,
  });
  useEffect(() => {
    if (!due || found === undefined || found?.at === at) return;
    setWaiting(found);
    if (found === null) readAgain();
  }, [due, found, at, readAgain]);

  const sending = useRef(false);
  const act = async <T,>(call: () => Promise<T>): Promise<T | null> => {
    if (sending.current) return null;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    setSaid('');
    try {
      return await call();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const set = async (time: string): Promise<string | null> => {
    if (entryId === null) return s.failed;
    try {
      const result = await act(() => schedule(entryId, time));
      if (result === null) return s.failed;
      if ('error' in result) return WORDS[result.error];
      setWaiting({ at: toTheMinute(result.at) });
      setTimeout(() => setSaid(s.setSaid.replace('{when}', aheadTime(result.at, new Date()))), SAY_AFTER_MS);
      return null;
    } catch {
      return s.failed;
    }
  };

  const cancel = async () => {
    if (entryId === null) return;
    try {
      const result = await act(() => unschedule(entryId));
      if (result === null) return;
      if ('error' in result) return setProblem(result.error === 'auth' ? WORDS.auth : s.cancelFailed);
      setWaiting(null);
      // Nothing waited: it was cancelled elsewhere, or its time had come and the request is made. The state says which.
      if (result.cancelled) setSaid(s.cancelledSaid);
      else readAgain();
    } catch {
      setProblem(s.cancelFailed);
    }
  };

  const shown = published ? waiting : null;
  // Of the time that still waits: once it is gone, that it could not be cancelled says nothing.
  return { offered, waiting: shown, busy, set, cancel, problem: shown === null ? null : problem, said };
}
