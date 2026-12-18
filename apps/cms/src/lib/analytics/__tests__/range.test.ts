import { describe, expect, it } from 'vitest';
import { DAY_MS as DAY, parseRange, umamiDateRange, windowDates } from '../range';

// 2026-12-17 14:30 in Reykjavík (UTC+0).
const NOW = new Date(Date.UTC(2026, 11, 17, 14, 30, 5, 123));

describe('parseRange', () => {
  it('takes 7, 30 and 90 days, and anything else is 30', () => {
    expect(parseRange('7')).toBe(7);
    expect(parseRange('30')).toBe(30);
    expect(parseRange('90')).toBe(90);
    for (const other of [undefined, '', '14', '7.0', ' 7', '07', '365', 'all', ['7'], ['7', '90']]) expect(parseRange(other)).toBe(30);
  });
});

// Umami v3.5.1, src/lib/date.ts parseDateRange('<n>day'): from the start of the day n days before
// today to the end of today, in the website's timezone; the UI then sends both as UTC milliseconds.
describe('umamiDateRange', () => {
  it('is the start of the day n days back to the end of today, Reykjavík time, as Umami\'s UI asks for "last n days"', () => {
    const today = Date.UTC(2026, 11, 17);
    for (const days of [7, 30, 90] as const) {
      const { startAt, endAt } = umamiDateRange(days, NOW);
      expect(startAt).toBe(today - days * DAY);
      expect(endAt).toBe(today + DAY - 1);
    }
    expect(new Date(umamiDateRange(7, NOW).startAt).toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(new Date(umamiDateRange(7, NOW).endAt).toISOString()).toBe('2026-12-17T23:59:59.999Z');
  });

  it('turns over at midnight in Reykjavík', () => {
    const lastMs = new Date(Date.UTC(2026, 11, 17, 23, 59, 59, 999));
    const firstMs = new Date(Date.UTC(2026, 11, 18, 0, 0, 0, 0));
    expect(umamiDateRange(7, lastMs).endAt).toBe(Date.UTC(2026, 11, 18) - 1);
    expect(umamiDateRange(7, firstMs).startAt).toBe(Date.UTC(2026, 11, 11));
  });

  // The rule above reads the Reykjavík day as the UTC day; that holds because Iceland keeps UTC all year.
  it('relies on Reykjavík being UTC+0 all year', () => {
    const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'Atlantic/Reykjavik', timeZoneName: 'longOffset' });
    for (const month of [0, 3, 6, 9]) expect(zone.formatToParts(new Date(Date.UTC(2026, month, 15))).find((p) => p.type === 'timeZoneName')?.value).toMatch(/^GMT(\+00:00)?$/);
  });
});

describe('windowDates', () => {
  it("names every day of a range's window, oldest first, today last: the days of the series", () => {
    const { startAt, endAt } = umamiDateRange(7, NOW);
    expect(windowDates(startAt, endAt)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
    for (const days of [30, 90] as const) {
      const range = umamiDateRange(days, NOW);
      const dates = windowDates(range.startAt, range.endAt);
      expect(dates).toHaveLength(days + 1);
      expect(dates.at(-1)).toBe('2026-12-17');
    }
  });
});

it('is shared with the browser: no server-only import, no environment, no network', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../range.ts', import.meta.url), 'utf8');
  expect(source).not.toMatch(/['"]server-only['"]|process\.env|fetch\(|^import /m);
});
