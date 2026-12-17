import { t } from '@/i18n/is';
import { formatDate, formatDayMonth } from '@/lib/icelandic-date';

// How the analytics page writes its figures. Fixed rules rather than `Intl` with 'is-IS', which
// Chrome lacks (lib/icelandic-date.ts), so the server and any browser write the same.

/** A count, its thousands grouped with a full stop: „1.234“. */
export function formatCount(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * The change against the period before, as Umami's own figures say it (v3.5.1, MetricCard): the
 * difference over the previous value, as a whole percent cut towards zero. Nothing before: no percent.
 */
export function changeLine(value: number, previous: number): string {
  if (value === previous) return t.analytics.unchanged;
  if (previous === 0) return t.analytics.noPrevious;
  const percent = Math.trunc(((value - previous) / previous) * 100);
  // Under one percent Umami says 0%, with no direction; so does this. Only equal values are „Óbreytt“.
  const sign = percent === 0 ? '' : value > previous ? '+' : '\u2212';
  return t.analytics.change.replace('{change}', `${sign}${Math.abs(percent)}%`);
}

/** The range's first and last day: „10. des. – 17. des. 2026“. */
export function periodLine(startAt: number, endAt: number): string {
  return t.analytics.period.replace('{from}', formatDayMonth(new Date(startAt))).replace('{to}', formatDate(new Date(endAt)));
}

/** A day of the series („2026-12-17“) as „17. des.“. */
export const dayLabel = (date: string): string => formatDayMonth(`${date}T12:00:00Z`);
