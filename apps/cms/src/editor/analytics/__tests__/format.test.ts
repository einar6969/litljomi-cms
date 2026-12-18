import { describe, expect, it } from 'vitest';
import { changeLine, changePercent, dayTitle, formatCount, periodLine } from '../format';

describe('formatCount', () => {
  it('groups thousands with a full stop, as Icelandic does, with no browser locale', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1000)).toBe('1.000');
    expect(formatCount(1234567)).toBe('1.234.567');
  });
});

// Umami v3.5.1, MetricCard: the change is (value − previous) / previous, as a whole percent cut towards zero.
describe('changeLine', () => {
  it('gives the change against the period before, as Umami counts it', () => {
    expect(changeLine(133, 140)).toBe('−5% frá fyrra tímabili');
    expect(changeLine(412, 380)).toBe('+8% frá fyrra tímabili');
    expect(changeLine(300, 100)).toBe('+200% frá fyrra tímabili');
  });

  it('says so when nothing changed, and when there is nothing to compare with', () => {
    expect(changeLine(5, 5)).toBe('Óbreytt frá fyrra tímabili');
    expect(changeLine(0, 0)).toBe('Óbreytt frá fyrra tímabili');
    expect(changeLine(12, 0)).toBe('Ekkert á fyrra tímabili');
  });

  it('says 0% for a change under one percent, as Umami does', () => {
    expect(changeLine(1003, 1000)).toBe('0% frá fyrra tímabili');
    expect(changeLine(997, 1000)).toBe('0% frá fyrra tímabili');
  });
});

describe('periodLine', () => {
  it('names the first and the last day, today included', () => {
    expect(periodLine(Date.UTC(2026, 11, 10), Date.UTC(2026, 11, 18) - 1)).toBe('10. des. – 17. des. 2026');
  });
});

describe('changePercent', () => {
  it('gives the change alone, signed, or nothing when there is no change to give', () => {
    expect(changePercent(412, 380)).toBe('+8%');
    expect(changePercent(133, 140)).toBe('−5%');
    expect(changePercent(1003, 1000)).toBe('0%');
    expect(changePercent(5, 5)).toBeNull();
    expect(changePercent(12, 0)).toBeNull();
  });
});

describe('dayTitle', () => {
  it('names a day of the series with its weekday, its date and its year, with no browser locale', () => {
    expect(dayTitle('2026-12-17')).toBe('Fimmtudagur 17. des. 2026');
    expect(dayTitle('2026-12-20')).toBe('Sunnudagur 20. des. 2026');
    expect(dayTitle('2027-01-04')).toBe('Mánudagur 4. jan. 2027');
  });
});
