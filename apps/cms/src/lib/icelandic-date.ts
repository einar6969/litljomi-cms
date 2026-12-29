// Icelandic dates and times in Reykjavík time, the same on the server and in every browser.
//
// Google Chrome ships no Icelandic locale data: `Intl.DateTimeFormat.supportedLocalesOf(['is'])` is
// empty there, and a format asked for 'is-IS' comes back in the default locale ("16 Nov 2026,
// 04:30"). A client component that formatted a date that way wrote different text from the server's
// and failed to hydrate (React #418). So nothing here asks the browser for an Icelandic locale: the
// month names are a fixed table, and the browser is asked only for the calendar and clock fields of
// an instant in the Atlantic/Reykjavik zone, in the 'en-US' locale every browser has. Use these, and
// not `toLocale*String` or `Intl.DateTimeFormat('is-IS')`, anywhere a date reaches the editor.

const TIME_ZONE = 'Atlantic/Reykjavik';

/** The short month names as Icelandic ICU writes them: a full stop after each, but not after "maí". */
const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maí', 'jún.', 'júl.', 'ágú.', 'sep.', 'okt.', 'nóv.', 'des.'] as const;

const LONG_MONTHS = ['janúar', 'febrúar', 'mars', 'apríl', 'maí', 'júní', 'júlí', 'ágúst', 'september', 'október', 'nóvember', 'desember'] as const;

// `h23` so midnight is 0 (`hour12: false` writes it as 24 in some engines).
const fields = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

/** An instant as the wall clock and calendar of Reykjavík show it. `month` counts from 1. */
export type ReykjavikParts = { year: number; month: number; day: number; hour: number; minute: number };

/** The Reykjavík calendar day and time of a moment, or null for a Date that holds none. */
export function reykjavikParts(date: Date): ReykjavikParts | null {
  if (Number.isNaN(date.getTime())) return null;
  const value: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const part of fields.formatToParts(date)) value[part.type] = Number(part.value);
  return { year: value.year!, month: value.month!, day: value.day!, hour: value.hour! % 24, minute: value.minute! };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A moment given as an ISO string or a Date; one it cannot read formats as an empty string. */
type Moment = string | Date;

function format(moment: Moment, write: (p: ReykjavikParts) => string): string {
  const parts = reykjavikParts(typeof moment === 'string' ? new Date(moment) : moment);
  return parts === null ? '' : write(parts);
}

/** "16. nóv." */
export const formatDayMonth = (moment: Moment): string => format(moment, (p) => `${p.day}. ${MONTHS[p.month - 1]}`);

/** "16. nóv. 2026" */
export const formatDate = (moment: Moment): string => format(moment, (p) => `${p.day}. ${MONTHS[p.month - 1]} ${p.year}`);

/** "16. nóvember", a day over what happened on it; with the year ("16. nóvember 2025") when it is not `now`'s. */
export const formatDayHeading = (moment: Moment, now: Date): string =>
  format(moment, (p) => `${p.day}. ${LONG_MONTHS[p.month - 1]}${p.year === reykjavikParts(now)?.year ? '' : ` ${p.year}`}`);

/** "04:30", on a 24-hour clock. */
export const formatTime = (moment: Moment): string => format(moment, (p) => `${pad(p.hour)}:${pad(p.minute)}`);

/** "16. nóv. 2026, 04:30" */
export const formatDateTime = (moment: Moment): string => format(moment, (p) => `${p.day}. ${MONTHS[p.month - 1]} ${p.year}, ${pad(p.hour)}:${pad(p.minute)}`);

// A date and time in a form (WR-07) is entered and shown on the site's clock, not the computer's: an
// editor abroad types the hour visitors will read. The site's zone is a constant for every tenant,
// Atlantic/Reykjavik, which is UTC+0 with no daylight saving and has been since 1968. The form reads
// it as exactly that, by arithmetic and not from the browser's time-zone data, so one stored value
// reads the same on the server and in every browser, whatever its data says of earlier years.

/** A day of the calendar. `month` counts from 1. */
export type CalendarDay = { year: number; month: number; day: number };

/** The site's offset from UTC as a stored date-time writes it. */
const SITE_OFFSET = '+00:00';

const padYear = (year: number) => String(year).padStart(4, '0');

/** The day of the site's calendar that a moment falls on, or null for a Date that holds none. */
export function siteDay(date: Date): CalendarDay | null {
  return Number.isNaN(date.getTime()) ? null : { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** `YYYY-MM-DDTHH:MM` of a moment on the site's clock, as a datetime-local input takes it; '' for a Date that holds none or a year the input cannot write. */
export function toSiteInput(date: Date): string {
  const day = siteDay(date);
  if (day === null || day.year < 1 || day.year > 9999) return '';
  return `${padYear(day.year)}-${pad(day.month)}-${pad(day.day)}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/**
 * A datetime-local input's value (`YYYY-MM-DDTHH:MM`, seconds dropped), read on the site's clock, as
 * the ISO date-time with the site's offset that the `datetime` kind stores; undefined for '' or a
 * value it cannot read. A day the month does not have moves on as the calendar does (the 30th of
 * February is the 2nd of March), so what is stored is always a real day.
 */
export function fromSiteInput(local: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (m === null) return undefined;
  const [, year, month, day, hour, minute] = m.map(Number) as [number, number, number, number, number, number];
  // Not `Date.UTC`, which reads a year under 100 as one of the 1900s.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, 0, 0);
  const written = toSiteInput(date);
  return written === '' ? undefined : `${written}${SITE_OFFSET}`;
}
