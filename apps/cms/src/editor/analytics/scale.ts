// The daily chart's scales (DailyChart). Pure, so the steps and the dates named are tested alone.

/**
 * The value axis: the series' highest value rounded up to a whole step of 1, 2, 2.5 or 5 in its
 * power of ten, with the smallest step that reaches it in four. Whole numbers only, since these are
 * counts; a series of zeros is drawn on a scale of one.
 */
export function valueScale(max: number): { top: number; ticks: number[] } {
  const highest = Math.max(1, Math.ceil(max));
  const magnitude = 10 ** Math.floor(Math.log10(highest / 4));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => Number.isInteger(s) && s * 4 >= highest) ?? 10 * magnitude;
  const top = Math.ceil(highest / step) * step;
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) };
}

/**
 * Which days the date axis names, as indexes into the series: every day of a week, else a day a
 * week apart (two in a quarter), counted back from today so each falls on today's weekday.
 */
export function dateTicks(days: number): number[] {
  const step = days <= 8 ? 1 : days <= 31 ? 7 : 14;
  const ticks: number[] = [];
  for (let i = days - 1; i >= 0; i -= step) ticks.unshift(i);
  return ticks;
}
