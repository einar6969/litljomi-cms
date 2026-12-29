// WR-08: how far away the day in a date field is, with its weekday: „föstudagur, eftir 6 daga“,
// „þriðjudagur, í dag“, „þriðjudagur, fyrir 3 vikum“. A wrong year or weekday is then seen at a glance.
// Days are counted on the site's calendar (lib/icelandic-date.ts), never the computer's.
//
// The count is exact wherever it can be: days for under two weeks, whole weeks up to eight, the same
// day of another month as months, the same day of another year as years. Anything else is rounded to
// the nearest week, month or year and says so with „um“.
import { t } from '@/i18n/is';
import { siteDay, type CalendarDay } from '@/lib/icelandic-date';
import { isSingular } from '../overview';

export type Day = CalendarDay;

const d = t.editor.date;

const DAY_MS = 86_400_000;
const DAYS_IN_MONTH = 365.2425 / 12;
const DAYS_IN_YEAR = 365.2425;
/** Up to here a whole number of weeks is said in weeks, and anything between in rounded weeks. */
const WEEKS_UNTIL = 56;

/** The day as a count of days, for differences and the weekday. Not `Date.UTC`, which reads a year under 100 as one of the 1900s. */
function dayNumber({ year, month, day }: Day): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return Math.round(date.getTime() / DAY_MS);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day a `date` field holds (`YYYY-MM-DD`), or null for none or a value that is no day of the calendar. */
export function dayOfDate(value: unknown): Day | null {
  const m = typeof value === 'string' ? ISO_DATE.exec(value) : null;
  if (m === null) return null;
  const day: Day = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  const date = new Date(0);
  date.setUTCFullYear(day.year, day.month - 1, day.day);
  // The 30th of February is no day: the calendar would move it on.
  return date.getUTCFullYear() === day.year && date.getUTCMonth() === day.month - 1 && date.getUTCDate() === day.day ? day : null;
}

/** The day of the site's calendar that a `datetime` field's moment falls on, or null for none or one it cannot read. */
export function dayOfDateTime(value: unknown): Day | null {
  return typeof value === 'string' && value !== '' ? siteDay(new Date(value)) : null;
}

export type Unit = keyof typeof d.units;
export type Case = 'accusative' | 'dative';

/** „6 daga“, „1 dag“, „3 vikum“: a number and its unit, in the case its preposition takes. 1, 21, 31 … take the singular, 11 does not. */
export function amountOf(n: number, unit: Unit, grammaticalCase: Case): string {
  const { one, many } = d.units[unit][grammaticalCase];
  return `${n} ${isSingular(n) ? one : many}`;
}

/** The count and its unit, and whether it is exact or rounded. */
function measure(target: Day, today: Day, days: number): { n: number; unit: Unit; exact: boolean } {
  const months = Math.abs((target.year - today.year) * 12 + (target.month - today.month));
  if (target.day === today.day && months > 0) {
    if (months % 12 === 0) return { n: months / 12, unit: 'year', exact: true };
    if (months < 12) return { n: months, unit: 'month', exact: true };
  }
  if (days % 7 === 0 && days <= WEEKS_UNTIL) return { n: days / 7, unit: 'week', exact: true };
  if (days < 14) return { n: days, unit: 'day', exact: true };
  if (days < WEEKS_UNTIL) return { n: Math.round(days / 7), unit: 'week', exact: false };
  const roundedMonths = Math.round(days / DAYS_IN_MONTH);
  if (roundedMonths < 12) return { n: roundedMonths, unit: 'month', exact: false };
  return { n: Math.max(1, Math.round(days / DAYS_IN_YEAR)), unit: 'year', exact: false };
}

/** „eftir 6 daga“, „í dag“, „fyrir um 3 vikum“: how far `target` is from `today`. */
export function distanceOf(target: Day, today: Day): string {
  const difference = dayNumber(target) - dayNumber(today);
  if (difference === 0) return d.today;
  if (difference === 1) return d.tomorrow;
  if (difference === -1) return d.yesterday;
  const ahead = difference > 0;
  const { n, unit, exact } = measure(target, today, Math.abs(difference));
  const words = ahead ? (exact ? d.ahead : d.aheadAbout) : exact ? d.ago : d.agoAbout;
  return words.replace('{amount}', amountOf(n, unit, ahead ? 'accusative' : 'dative'));
}

/** The weekdays' keys in is.ts, from Sunday. */
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** The weekday of a day, in lower case: „föstudagur“. */
export function weekdayOf(day: Day): string {
  // Day 0 (1 January 1970) was a Thursday.
  return d.weekdays[WEEKDAYS[(((dayNumber(day) + 4) % 7) + 7) % 7]!];
}

/** The line beside a date field: „föstudagur, eftir 6 daga“. */
export function dateDistance(target: Day, today: Day): string {
  return d.line.replace('{weekday}', weekdayOf(target)).replace('{distance}', distanceOf(target, today));
}
