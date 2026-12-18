import { t } from '@/i18n/is';
import { formatDate, formatDayMonth } from '@/lib/icelandic-date';

// How the analytics page writes its figures. Fixed rules rather than `Intl` with 'is-IS', which
// Chrome lacks (lib/icelandic-date.ts), so the server and any browser write the same.

/** A change chip's class (controls.css): which way the figure moved, and no more. */
export const chipClass = (value: number, previous: number): string => (value > previous ? 'chip chip-up' : value < previous ? 'chip chip-down' : 'chip');

/** A count, its thousands grouped with a full stop: „1.234“. */
export function formatCount(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * The change against the period before, as Umami's own figures say it (v3.5.1, MetricCard): the
 * difference over the previous value, as a whole percent cut towards zero: „+12%“, „−8%“. None when
 * nothing changed or there is nothing before to compare with.
 */
export function changePercent(value: number, previous: number): string | null {
  if (value === previous || previous === 0) return null;
  const percent = Math.trunc(((value - previous) / previous) * 100);
  // Under one percent Umami says 0%, with no direction; so does this. Only equal values are „Óbreytt“.
  const sign = percent === 0 ? '' : value > previous ? '+' : '\u2212';
  return `${sign}${Math.abs(percent)}%`;
}

/** The change as one line: „+12% frá fyrra tímabili“, „Óbreytt …“ or „Ekkert á fyrra tímabili“. */
export function changeLine(value: number, previous: number): string {
  if (value === previous) return t.analytics.unchanged;
  const percent = changePercent(value, previous);
  return percent === null ? t.analytics.noPrevious : t.analytics.change.replace('{change}', percent);
}

/** The range's first and last day: „10. des. – 17. des. 2026“. */
export function periodLine(startAt: number, endAt: number): string {
  return t.analytics.period.replace('{from}', formatDayMonth(new Date(startAt))).replace('{to}', formatDate(new Date(endAt)));
}

/** A day of the series („2026-12-17“) as „17. des.“. */
export const dayLabel = (date: string): string => formatDayMonth(`${date}T12:00:00Z`);

/** The weekdays' keys in is.ts, in `getUTCDay`'s order. */
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/**
 * A day of the series as the chart's tooltip heads it: „Fimmtudagur 17. des. 2026“. The weekday is
 * counted from the date itself, a day of Reykjavík's calendar, which is UTC all year.
 */
export function dayTitle(date: string): string {
  const weekday = t.analytics.weekdays[WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]!];
  return `${weekday} ${formatDate(`${date}T12:00:00Z`)}`;
}
