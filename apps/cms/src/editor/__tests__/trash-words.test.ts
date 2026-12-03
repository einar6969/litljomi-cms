// H2: the trash's day words, in Reykjavík calendar days for "deleted", and whole days left (rounded
// up) for the automatic purge; singular when n ends in 1 but not in 11.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { deletedLine, purgeLine, selectedLine, trashedLine } from '../trash/words';

const p = t.trash.page;
const now = new Date('2026-12-03T12:00:00Z');

describe('deletedLine', () => {
  it('today, yesterday, and n days ago in Reykjavík days', () => {
    expect(deletedLine('2026-12-03T00:10:00Z', now)).toBe(p.deletedToday);
    expect(deletedLine('2026-12-02T23:59:00Z', now)).toBe(p.deletedYesterday);
    expect(deletedLine('2026-12-01T08:00:00Z', now)).toBe('Eytt fyrir 2 dögum');
    expect(deletedLine('2026-11-12T08:00:00Z', now)).toBe('Eytt fyrir 21 degi');
    expect(deletedLine('2026-11-22T08:00:00Z', now)).toBe('Eytt fyrir 11 dögum');
  });

  it('a time ahead of the clock reads as today; an unreadable one as nothing', () => {
    expect(deletedLine('2026-12-03T13:00:00Z', now)).toBe(p.deletedToday);
    expect(deletedLine('nope', now)).toBe('');
  });
});

describe('purgeLine', () => {
  it('whole days left, rounded up', () => {
    expect(purgeLine('2027-01-02T11:00:00Z', now)).toBe('Eyðist sjálfkrafa eftir 30 daga');
    expect(purgeLine('2026-12-04T11:00:00Z', now)).toBe('Eyðist sjálfkrafa eftir 1 dag');
    expect(purgeLine('2026-12-24T13:00:00Z', now)).toBe('Eyðist sjálfkrafa eftir 22 daga');
    expect(purgeLine('2026-12-24T11:00:00Z', now)).toBe('Eyðist sjálfkrafa eftir 21 dag');
  });

  it('soon, once the window has ended (an item the sweep cannot delete yet)', () => {
    expect(purgeLine('2026-12-03T12:00:00Z', now)).toBe(p.purgeSoon);
    expect(purgeLine('2026-11-01T00:00:00Z', now)).toBe(p.purgeSoon);
    expect(purgeLine('nope', now)).toBe('');
  });
});

describe('the library\'s counts', () => {
  it('selected and trashed, singular and plural', () => {
    expect(selectedLine(1)).toBe('1 skrá valin');
    expect(selectedLine(3)).toBe('3 skrár valdar');
    expect(trashedLine(21)).toBe('21 skrá fór í ruslakörfuna.');
    expect(trashedLine(11)).toBe('11 skrár fóru í ruslakörfuna.');
  });
});
