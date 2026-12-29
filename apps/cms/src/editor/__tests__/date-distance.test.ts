// WR-08: how far away a date is, in words, with its weekday. Icelandic agreement: „eftir“ takes the
// accusative and „fyrir“ the dative, and 1, 21, 31 … take the singular while 11 does not.
import { describe, expect, it } from 'vitest';
import { amountOf, dateDistance, dayOfDate, dayOfDateTime, type Day } from '../form/date-distance';

const day = (iso: string): Day => dayOfDate(iso)!;
/** Tuesday 29 December 2026. */
const TODAY = day('2026-12-29');
const from = (iso: string, today = TODAY) => dateDistance(day(iso), today);

describe('the amount, by case and number', () => {
  it.each([
    [1, 'day', 'accusative', '1 dag'],
    [2, 'day', 'accusative', '2 daga'],
    [6, 'day', 'accusative', '6 daga'],
    [11, 'day', 'accusative', '11 daga'],
    [21, 'day', 'accusative', '21 dag'],
    [1, 'week', 'accusative', '1 viku'],
    [3, 'week', 'accusative', '3 vikur'],
    [1, 'month', 'accusative', '1 mánuð'],
    [2, 'month', 'accusative', '2 mánuði'],
    [1, 'year', 'accusative', '1 ár'],
    [5, 'year', 'accusative', '5 ár'],
    [1, 'day', 'dative', '1 degi'],
    [6, 'day', 'dative', '6 dögum'],
    [11, 'day', 'dative', '11 dögum'],
    [21, 'day', 'dative', '21 degi'],
    [1, 'week', 'dative', '1 viku'],
    [3, 'week', 'dative', '3 vikum'],
    [1, 'month', 'dative', '1 mánuði'],
    [2, 'month', 'dative', '2 mánuðum'],
    [1, 'year', 'dative', '1 ári'],
    [2, 'year', 'dative', '2 árum'],
    [21, 'year', 'dative', '21 ári'],
    [111, 'year', 'dative', '111 árum'],
  ] as const)('%i %s in the %s is „%s“', (n, unit, grammaticalCase, words) => {
    expect(amountOf(n, unit, grammaticalCase)).toBe(words);
  });
});

describe('how far away a day is', () => {
  it('names today, tomorrow and yesterday, each with its weekday', () => {
    expect(from('2026-12-29')).toBe('þriðjudagur, í dag');
    expect(from('2026-12-30')).toBe('miðvikudagur, á morgun');
    expect(from('2026-12-28')).toBe('mánudagur, í gær');
  });

  it('names every weekday', () => {
    const week = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
    expect(week.map((iso) => from(iso).split(',')[0])).toEqual(['sunnudagur', 'mánudagur', 'þriðjudagur', 'miðvikudagur', 'fimmtudagur', 'föstudagur', 'laugardagur']);
  });

  it('counts days exactly for under two weeks, across the year\'s end', () => {
    expect(from('2027-01-01', day('2026-12-26'))).toBe('föstudagur, eftir 6 daga');
    expect(from('2026-12-31')).toBe('fimmtudagur, eftir 2 daga');
    expect(from('2027-01-11')).toBe('mánudagur, eftir 13 daga');
    expect(from('2026-12-23')).toBe('miðvikudagur, fyrir 6 dögum');
    expect(from('2026-12-27')).toBe('sunnudagur, fyrir 2 dögum');
    expect(from('2026-12-16')).toBe('miðvikudagur, fyrir 13 dögum');
  });

  it('counts whole weeks as weeks', () => {
    expect(from('2027-01-05')).toBe('þriðjudagur, eftir 1 viku');
    expect(from('2027-01-12')).toBe('þriðjudagur, eftir 2 vikur');
    expect(from('2027-01-19')).toBe('þriðjudagur, eftir 3 vikur');
    expect(from('2026-12-22')).toBe('þriðjudagur, fyrir 1 viku');
    expect(from('2026-12-08')).toBe('þriðjudagur, fyrir 3 vikum');
    expect(from('2026-11-03')).toBe('þriðjudagur, fyrir 8 vikum');
  });

  it('says „um“ where the weeks are rounded, and never where they are exact', () => {
    // 17 days is nearer two weeks, 18 nearer three.
    expect(from('2027-01-15')).toBe('föstudagur, eftir um 2 vikur');
    expect(from('2027-01-16')).toBe('laugardagur, eftir um 3 vikur');
    expect(from('2026-12-12')).toBe('laugardagur, fyrir um 2 vikum');
    expect(from('2026-12-11')).toBe('föstudagur, fyrir um 3 vikum');
    expect(from('2027-01-12')).not.toContain(' um ');
  });

  it('counts the same day of another month as whole months', () => {
    expect(from('2027-01-29')).toBe('föstudagur, eftir 1 mánuð');
    expect(from('2027-02-15', day('2026-12-15'))).toBe('mánudagur, eftir 2 mánuði');
    expect(from('2026-11-29')).toBe('sunnudagur, fyrir 1 mánuði');
    expect(from('2026-10-29')).toBe('fimmtudagur, fyrir 2 mánuðum');
    expect(from('2027-11-29')).toBe('mánudagur, eftir 11 mánuði');
    // Four weeks and one month at once (a February of 28 days): the month.
    expect(from('2027-03-01', day('2027-02-01'))).toBe('mánudagur, eftir 1 mánuð');
  });

  it('rounds to months from eight weeks on, with „um“', () => {
    // 61 days.
    expect(from('2027-02-28')).toBe('sunnudagur, eftir um 2 mánuði');
    // 59 days back.
    expect(from('2026-10-31')).toBe('laugardagur, fyrir um 2 mánuðum');
    // 200 days.
    expect(from('2027-07-17')).toBe('laugardagur, eftir um 7 mánuði');
  });

  it('counts the same day of another year as whole years, and rounds the rest', () => {
    expect(from('2027-12-29')).toBe('miðvikudagur, eftir 1 ár');
    expect(from('2025-12-29')).toBe('mánudagur, fyrir 1 ári');
    expect(from('2024-12-29')).toBe('sunnudagur, fyrir 2 árum');
    expect(from('2031-12-29')).toBe('mánudagur, eftir 5 ár');
    // A year typed wrong: the fifth of January of the year that is ending, 358 days back.
    expect(from('2026-01-05')).toBe('mánudagur, fyrir um 1 ári');
    expect(from('2028-08-01')).toBe('þriðjudagur, eftir um 2 ár');
    // Fourteen months to the day is no whole number of years.
    expect(from('2028-02-29')).toBe('þriðjudagur, eftir um 1 ár');
  });

  it('counts across a leap day', () => {
    expect(from('2028-03-01', day('2028-02-28'))).toBe('miðvikudagur, eftir 2 daga');
    expect(from('2027-03-01', day('2027-02-28'))).toBe('mánudagur, á morgun');
  });
});

describe('the day a field holds', () => {
  it('reads a date as it is written', () => {
    expect(dayOfDate('2026-12-29')).toEqual({ year: 2026, month: 12, day: 29 });
    expect(dayOfDate('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it('reads nothing from an empty value or one that is no calendar day', () => {
    for (const value of [undefined, null, '', 42, '2026-12', '2026-02-30', '29.12.2026', '2026-12-29T10:00:00Z']) expect(dayOfDate(value)).toBeNull();
  });

  it('reads a date-time\'s day in Reykjavík, whatever offset it was stored with', () => {
    expect(dayOfDateTime('2026-12-29T23:30+00:00')).toEqual({ year: 2026, month: 12, day: 29 });
    // Half past midnight in Berlin is still the evening before in Reykjavík.
    expect(dayOfDateTime('2026-12-30T00:30+01:00')).toEqual({ year: 2026, month: 12, day: 29 });
    // Late evening in New York is the next morning in Reykjavík.
    expect(dayOfDateTime('2026-12-29T21:00-05:00')).toEqual({ year: 2026, month: 12, day: 30 });
    expect(dayOfDateTime('2026-07-01T00:00Z')).toEqual({ year: 2026, month: 7, day: 1 });
  });

  it('reads nothing from a date-time it cannot read', () => {
    for (const value of [undefined, null, '', 'á morgun', 7]) expect(dayOfDateTime(value)).toBeNull();
  });
});
