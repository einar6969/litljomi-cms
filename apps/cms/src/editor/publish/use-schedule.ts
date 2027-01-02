'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { scheduleUnpublishAction, unschedulePublishAction, unscheduleUnpublishAction, type PublishAsk, type ScheduleError } from '@/app/(editor)/t/[tenant]/publish-actions';
import { t } from '@/i18n/is';
import { createBrowserEditorClient } from '@/lib/supabase/browser';
import { usePolled } from '../media/use-polled';
import { aheadTime, isDue, SCHEDULE_COLUMNS, scheduleOf, scheduleWords, toTheMinute, type Schedule, type Scheduled, type ScheduleRow } from './schedule';
import type { Publication } from './use-publication';

const s = t.publish.schedule;

const p = s.publish;
const WORDS: Record<ScheduleError, string> = {
  invalid: s.empty,
  past: s.past,
  far: s.far,
  off: s.off,
  auth: t.editor.signedOut,
  tenant_inactive: t.tenant.inactiveBody,
  not_published: t.publish.notPublished,
  order: p.beforeLeaving,
  in_flight: p.inFlight,
  conflict: p.conflict,
  no_changes: p.noChanges,
  gaps: p.gaps,
  reference: p.reference,
  outdated: p.outdated,
  address_changed: t.address.changedSchedule,
  error: s.failed,
};

/** What setting a time answers: null when it is set, what to say, or the question a publish asks first (`AskFirst`). */
export type SetAnswer = string | null | PublishAsk;

export type Scheduling = {
  /** What the time is for. */
  action: Scheduled;
  /** An editor may set a time: the switch (`scheduled_publishing`, `scheduled_withdrawal`) is on for the tenant. */
  offered: boolean;
  /** The time that waits; null for none, undefined while it is not known (it could not be read). */
  waiting: Schedule | null | undefined;
  /** Being set or cancelled. */
  busy: boolean;
  /** Sets the time, or replaces the one there is. `confirmed`: the draft version whose question was answered. */
  set: (at: string, confirmed?: number) => Promise<SetAnswer>;
  /** True once it is cancelled. */
  cancel: () => Promise<boolean>;
  /** The time is gone, by what was done elsewhere on the page. */
  forget: () => void;
  /** Its time came and the request it became is not decided yet, as far as this page knows. */
  fired: boolean;
  /** Why the last cancelling did not go through. */
  problem: string | null;
  /** What was just done, for a screen reader. */
  said: string;
};

/** What waits for the entry now, read with the editor's own session (RLS). */
async function loadSchedule(entryId: string, tenantId: string, action: Scheduled = 'unpublish'): Promise<Schedule | null> {
  const { data, error } = await createBrowserEditorClient().from('entry_schedule_list').select(SCHEDULE_COLUMNS).eq('tenant_id', tenantId).eq('entry_id', entryId).eq('action', action).maybeSingle();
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

const isUndecided = ({ status }: { status: string }): boolean => status === 'pending' || status === 'validating';

/** How long the page waits for the request a time became, before it takes it that there is none: it was cancelled elsewhere. */
const FIRED_MS = 15_000;

/**
 * The time set for an entry to appear on its site or to leave it (decision 113.1), for the page that shows it: what waits, setting
 * it and cancelling it. The database holds it, and makes the request when the time comes.
 *
 * **When the time comes** on an open page, what waits is read again until it is gone, and the entry's state
 * with it: from then on the request says what becomes of it, as it does of one asked for here. An entry that
 * leaves the site in any other way takes both times with it (the database's trigger), and so does this; as one
 * that is published in any other way does the time of its publication. A publication that is decided and not carried
 * out takes the withdrawal that was to follow it, of an entry that is not on the site.
 */
export function useSchedule({
  action = 'unpublish',
  entryId,
  tenantId,
  offered,
  initial,
  publication,
  follows = false,
  schedule = scheduleUnpublishAction,
  unschedule = action === 'publish' ? unschedulePublishAction : unscheduleUnpublishAction,
  load = loadSchedule,
}: {
  action?: Scheduled;
  entryId: string | null;
  tenantId: string;
  offered: boolean;
  initial: Schedule | null | undefined;
  publication: Pick<Publication, 'published' | 'readAgain' | 'answering'>;
  /** Of a withdrawal: a publication of the entry is still to come. */
  follows?: boolean;
  schedule?: (entryId: string, at: string, confirmed?: number) => Promise<{ at: string } | { error: ScheduleError } | PublishAsk>;
  unschedule?: typeof unscheduleUnpublishAction;
  load?: typeof loadSchedule;
}): Scheduling {
  const [waiting, setWaiting] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const { published, readAgain, answering } = publication;
  const words = scheduleWords[action];

  const wasPublished = useRef(published);
  useEffect(() => {
    if (wasPublished.current && !published) setWaiting(null);
    wasPublished.current = published;
  }, [published]);
  const notCarriedOut = answering?.action === 'publish' && !isUndecided(answering) && answering.status !== 'committed';
  useEffect(() => {
    if (action === 'unpublish' && notCarriedOut && !published && !follows) setWaiting(null);
  }, [action, notCarriedOut, published, follows]);
  // Published, whoever asked: a publication that waited has nothing left to do.
  const committed = answering?.status === 'committed' && answering.action === 'publish' ? answering.request_id : null;
  const wasCommitted = useRef(committed);
  useEffect(() => {
    if (action === 'publish' && committed !== null && committed !== wasCommitted.current) setWaiting(null);
    wasCommitted.current = committed;
  }, [action, committed]);

  // Between the time and its request's answer. `before`: the newest request when the time was found gone.
  const [firedAfter, setFiredAfter] = useState<{ before: string | null } | null>(null);
  const answeringId = answering?.request_id ?? null;
  // One that is undecided by then is the one the time became: no time is set while another is.
  const before = answering && isUndecided(answering) ? null : answeringId;
  const decided = firedAfter !== null && answeringId !== firedAfter.before && !!answering && !isUndecided(answering);
  const asked = firedAfter !== null && answeringId !== firedAfter.before;
  useEffect(() => {
    if (firedAfter === null) return;
    if (decided) return setFiredAfter(null);
    if (asked) return;
    const none = setTimeout(() => setFiredAfter(null), FIRED_MS);
    return () => clearTimeout(none);
  }, [firedAfter, decided, asked]);

  const at = waiting?.at ?? null;
  const due = useDue(at);
  const { value: found } = usePolled<Schedule | null | undefined>(async () => (entryId === null ? null : load(entryId, tenantId, action)), {
    run: 0,
    initial: waiting,
    pace: (known) => (due && known && isDue(known.at, new Date()) ? 'soon' : false),
    key: `${at}:${due}`,
  });
  useEffect(() => {
    if (!due || found === undefined || found?.at === at) return;
    setWaiting(found);
    if (found !== null) return;
    setFiredAfter({ before });
    readAgain();
  }, [due, found, at, readAgain, before]);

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

  const set = async (time: string, confirmed?: number): Promise<SetAnswer> => {
    if (entryId === null) return s.failed;
    try {
      const result = await act(() => (confirmed === undefined ? schedule(entryId, time) : schedule(entryId, time, confirmed)));
      if (result === null) return s.failed;
      if ('error' in result) return action === 'unpublish' && result.error === 'order' ? s.afterAppears : WORDS[result.error];
      if ('ask' in result) return result;
      setWaiting({ at: toTheMinute(result.at) });
      setTimeout(() => setSaid(words.setSaid.replace('{when}', aheadTime(result.at, new Date()))), SAY_AFTER_MS);
      return null;
    } catch {
      return s.failed;
    }
  };

  const cancel = async (): Promise<boolean> => {
    if (entryId === null) return false;
    try {
      const result = await act(() => unschedule(entryId));
      if (result === null) return false;
      if ('error' in result) {
        setProblem(result.error === 'auth' ? WORDS.auth : s.cancelFailed);
        return false;
      }
      setWaiting(null);
      // Nothing waited: it was cancelled elsewhere, or its time had come and the request is made. The state says which.
      if (result.cancelled) setSaid(words.cancelledSaid);
      else {
        setFiredAfter({ before });
        readAgain();
      }
      return result.cancelled;
    } catch {
      setProblem(s.cancelFailed);
      return false;
    }
  };

  const forget = useCallback(() => setWaiting(null), []);
  // Of the time that still waits: once it is gone, that it could not be cancelled says nothing.
  // Unread, it is said where it could matter: of an entry that is on the site, or where a time can be set.
  const shown = waiting === undefined && (action === 'publish' ? !offered : !published) ? null : waiting;
  return { action, offered, waiting: shown, busy, set, cancel, forget, fired: firedAfter !== null, problem: waiting === null ? null : problem, said };
}
