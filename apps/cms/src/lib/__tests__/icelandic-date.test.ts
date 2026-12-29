import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDate, formatDateTime, formatDayHeading, formatDayMonth, formatTime, fromSiteInput, reykjavikParts, siteDay, toSiteInput } from '../icelandic-date';

describe('the Icelandic dates, in Reykjavík time', () => {
  it('writes a date and time as "16. nóv. 2026, 04:30"', () => {
    expect(formatDateTime('2026-11-16T04:30:00Z')).toBe('16. nóv. 2026, 04:30');
    expect(formatDateTime('2026-05-03T09:07:00Z')).toBe('3. maí 2026, 09:07');
  });

  it('writes a date, a day and month, and a time of day', () => {
    expect(formatDate('2026-11-16T04:30:00Z')).toBe('16. nóv. 2026');
    expect(formatDayMonth('2026-11-16T04:30:00Z')).toBe('16. nóv.');
    expect(formatTime('2026-11-16T04:30:00Z')).toBe('04:30');
  });

  it('has the twelve short month names ICU gives, "maí" without a full stop', () => {
    const names = Array.from({ length: 12 }, (_, month) => formatDayMonth(new Date(Date.UTC(2026, month, 15, 12))));
    expect(names).toEqual([
      '15. jan.',
      '15. feb.',
      '15. mar.',
      '15. apr.',
      '15. maí',
      '15. jún.',
      '15. júl.',
      '15. ágú.',
      '15. sep.',
      '15. okt.',
      '15. nóv.',
      '15. des.',
    ]);
  });

  it('writes a day heading with the whole month, and the year only when it is another', () => {
    const now = new Date('2026-12-28T12:00:00Z');
    expect(formatDayHeading('2026-12-22T13:58:00Z', now)).toBe('22. desember');
    expect(formatDayHeading('2025-12-31T23:59:59Z', now)).toBe('31. desember 2025');
    expect(formatDayHeading('2026-05-03T00:00:00Z', now)).toBe('3. maí');
  });

  it('gives the day without a leading zero and the time with one', () => {
    expect(formatDateTime('2026-10-04T08:05:00Z')).toBe('4. okt. 2026, 08:05');
  });

  it('shows midnight as 00:00, never 24:00', () => {
    expect(formatTime('2026-11-16T00:00:00Z')).toBe('00:00');
    expect(formatDateTime('2026-11-16T00:05:00Z')).toBe('16. nóv. 2026, 00:05');
    expect(formatDateTime('2026-11-15T23:59:00Z')).toBe('15. nóv. 2026, 23:59');
  });

  it('turns the year over at midnight in Reykjavík, which is UTC all year', () => {
    expect(formatDateTime('2026-12-31T23:59:59Z')).toBe('31. des. 2026, 23:59');
    expect(formatDateTime('2027-01-01T00:00:00Z')).toBe('1. jan. 2027, 00:00');
    expect(formatDateTime('2026-07-01T12:00:00Z')).toBe('1. júl. 2026, 12:00');
  });

  it('reads an instant with another offset in Reykjavík time', () => {
    expect(formatDateTime('2026-11-16T01:30:00+02:00')).toBe('15. nóv. 2026, 23:30');
    expect(formatDateTime('2026-11-15T20:30:00-05:00')).toBe('16. nóv. 2026, 01:30');
  });

  it('takes a Date as well as an ISO string', () => {
    expect(formatDateTime(new Date('2026-11-16T04:30:00Z'))).toBe('16. nóv. 2026, 04:30');
  });

  it('gives the parts of the Reykjavík calendar day', () => {
    expect(reykjavikParts(new Date('2026-11-16T04:30:00Z'))).toEqual({ year: 2026, month: 11, day: 16, hour: 4, minute: 30 });
    expect(reykjavikParts(new Date('2026-11-16T00:00:00Z'))).toEqual({ year: 2026, month: 11, day: 16, hour: 0, minute: 0 });
  });

  it('gives an empty string for a moment it cannot read, and never throws', () => {
    expect(formatDateTime('not a date')).toBe('');
    expect(formatDate('')).toBe('');
    expect(formatDayMonth(new Date(Number.NaN))).toBe('');
    expect(formatTime('2026-13-45')).toBe('');
    expect(reykjavikParts(new Date(Number.NaN))).toBeNull();
  });
});

// WR-07: a date and time in a form is on the site's clock, Reykjavík's, read as UTC+0 by arithmetic.
describe('the site\'s clock for a form\'s date and time', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it.each(['UTC', 'Europe/Berlin', 'America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Kiritimati'])('with the computer in %s, reads and writes the same wall time', (tz) => {
    process.env.TZ = tz;
    expect(toSiteInput(new Date('2026-11-14T19:30:00Z'))).toBe('2026-11-14T19:30');
    expect(toSiteInput(new Date('2026-07-01T00:00:00+02:00'))).toBe('2026-06-30T22:00');
    expect(fromSiteInput('2026-11-14T19:30')).toBe('2026-11-14T19:30+00:00');
    expect(fromSiteInput('2026-07-01T00:00')).toBe('2026-07-01T00:00+00:00');
    expect(siteDay(new Date('2026-12-31T23:59:59Z'))).toEqual({ year: 2026, month: 12, day: 31 });
    expect(siteDay(new Date('2027-01-01T00:00:00Z'))).toEqual({ year: 2027, month: 1, day: 1 });
  });

  it('agrees with the Reykjavík calendar the rest of the editor writes', () => {
    for (const iso of ['2026-01-01T00:00:00Z', '2026-06-21T23:59:00Z', '2026-12-31T23:59:00Z', '2026-03-29T01:30:00Z']) {
      const parts = reykjavikParts(new Date(iso))!;
      expect(siteDay(new Date(iso))).toEqual({ year: parts.year, month: parts.month, day: parts.day });
      expect(toSiteInput(new Date(iso))).toBe(iso.slice(0, 16));
    }
  });

  it('what it writes is the instant that was typed', () => {
    expect(new Date(fromSiteInput('2026-11-14T19:30')!).toISOString()).toBe('2026-11-14T19:30:00.000Z');
    expect(toSiteInput(new Date(fromSiteInput('2028-02-29T12:00')!))).toBe('2028-02-29T12:00');
  });

  it('drops seconds, keeps a year under 1000 in four digits, and moves a day the month lacks on as the calendar does', () => {
    expect(fromSiteInput('2026-11-14T19:30:45')).toBe('2026-11-14T19:30+00:00');
    expect(fromSiteInput('0099-01-01T00:00')).toBe('0099-01-01T00:00+00:00');
    expect(toSiteInput(new Date('0099-01-01T00:00:00Z'))).toBe('0099-01-01T00:00');
    expect(fromSiteInput('2026-02-30T10:00')).toBe('2026-03-02T10:00+00:00');
  });

  it('reads nothing from what is no date and time', () => {
    expect(fromSiteInput('')).toBeUndefined();
    expect(fromSiteInput('2026-11-14')).toBeUndefined();
    expect(fromSiteInput('á morgun')).toBeUndefined();
    expect(fromSiteInput('0000-01-01T00:00')).toBeUndefined();
    expect(toSiteInput(new Date(Number.NaN))).toBe('');
    expect(toSiteInput(new Date('+010000-01-01T00:00:00Z'))).toBe('');
    expect(siteDay(new Date(Number.NaN))).toBeNull();
  });
});

// Google Chrome ships no Icelandic locale data: Intl.DateTimeFormat.supportedLocalesOf(['is']) is
// empty, and a format asked for 'is-IS' comes back in the default locale ("16 Nov 2026, 04:30").
// Rendered there, a date written by the server in Icelandic would not hydrate (React #418).
describe('without Icelandic locale data in the browser', () => {
  const RealDateTimeFormat = Intl.DateTimeFormat;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('writes the same Icelandic text, because it asks the browser for no Icelandic locale', async () => {
    const asked: string[] = [];
    // The way Chrome answers: any Icelandic locale falls back to the default, US English.
    const WithoutIcelandic = function (this: unknown, locales?: string | string[], options?: Intl.DateTimeFormatOptions) {
      const first = Array.isArray(locales) ? locales[0] : locales;
      if (first !== undefined) asked.push(first);
      return new RealDateTimeFormat(first?.startsWith('is') ? 'en-US' : locales, options);
    } as unknown as typeof Intl.DateTimeFormat;
    WithoutIcelandic.supportedLocalesOf = RealDateTimeFormat.supportedLocalesOf.bind(RealDateTimeFormat);
    vi.stubGlobal('Intl', { ...Intl, DateTimeFormat: WithoutIcelandic });
    vi.resetModules();

    const fresh = await import('../icelandic-date');
    expect(fresh.formatDateTime('2026-11-16T04:30:00Z')).toBe('16. nóv. 2026, 04:30');
    expect(fresh.formatDate('2026-11-16T04:30:00Z')).toBe('16. nóv. 2026');
    expect(fresh.formatDayMonth('2026-11-16T04:30:00Z')).toBe('16. nóv.');
    expect(fresh.formatTime('2026-11-16T04:30:00Z')).toBe('04:30');
    expect(asked.filter((locale) => locale.startsWith('is'))).toEqual([]);
  });
});
