// A withdrawal an editor has set a time for (decision 113.1; architecture §4.3): what waits, and how it is
// said. A row waits, or it is gone: what became of it is the request's to say, like any other's (§7.4). So
// nothing here says that an entry has left the site, only when it is set to.
import { t } from '@/i18n/is';
import { formatDate, formatDayMonth, formatTime, fromSiteInput, siteDay, toSiteInput } from '@/lib/icelandic-date';

/** The time that waits for an entry (`api.entry_schedule_list`). Who set it is not shown while it waits (decision 117.1 lists where a name is). */
export type Schedule = { at: string };

/** A time as the database wrote it, as a form holds and sends it: to the minute (`fromSiteInput`). */
export const toTheMinute = (iso: string): string => fromSiteInput(toSiteInput(new Date(iso))) ?? iso;

/** A row of `api.entry_schedule_list`. */
export type ScheduleRow = { due_at: string };
export const SCHEDULE_COLUMNS = 'due_at';
export const scheduleOf = (row: ScheduleRow): Schedule => ({ at: toTheMinute(row.due_at) });

const s = t.publish.schedule;

/** „í dag kl. 10:00“, „á morgun kl. 10:00“, „5. jan. kl. 10:00“, or with the year when it is not `now`'s. */
export function aheadTime(iso: string, now: Date): string {
  const date = new Date(iso);
  const then = siteDay(date);
  const today = siteDay(now);
  if (then === null || today === null) return '';
  const days = (Date.UTC(then.year, then.month - 1, then.day) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000;
  const day = days === 0 ? t.overview.today : days === 1 ? t.editor.date.tomorrow : (then.year === today.year ? formatDayMonth : formatDate)(date);
  return t.publish.controls.at.replace('{day}', day).replace('{time}', formatTime(date));
}

export const isDue = (iso: string, now: Date): boolean => Date.parse(iso) <= now.getTime();

/** „Fer af vef 5. jan. kl. 10:00“; once the time has come and the request is not made yet, „Fer af vef á næstu mínútum“. */
export const leavesLine = (iso: string, now: Date): string => (isDue(iso, now) ? s.leaving : s.leaves.replace('{when}', aheadTime(iso, now)));
