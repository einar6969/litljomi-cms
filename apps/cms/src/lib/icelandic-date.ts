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
