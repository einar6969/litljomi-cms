import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { dayDistance, isDue, isStale, lastReviewed, LISTED, namedAs, newestFirst, presentPeople, shownOf, type Note, type People } from '../people';

const people: People = { ok: true, you: 'me', invitations: 0, people: [{ id: 'me', name: 'Anna Jónsdóttir', litljomi: false }, { id: 'b', name: 'Birkir Valsson', litljomi: false }, { id: 'l', name: 'Einhver', litljomi: true }, { id: 'n', name: null, litljomi: false }] };
const now = new Date('2026-12-30T12:00:00Z');

describe('who is named (117.1)', () => {
  it('the reader, a colleague, Litljómi, and nobody guessed at', () => {
    expect(namedAs(people, 'me')).toMatchObject({ name: t.home.you, tone: 'you' });
    expect(namedAs(people, 'b')).toEqual({ name: 'Birkir Valsson', tone: 'other', initials: 'BV' });
    expect(namedAs(people, 'l')).toMatchObject({ name: 'Litljómi', tone: 'litljomi' });
    for (const id of ['n', 'left the site']) expect(namedAs(people, id)).toMatchObject({ name: t.home.otherEditor, tone: 'other' });
    expect(namedAs({ ok: false }, 'b')).toMatchObject({ name: t.home.otherEditor, tone: 'other' });
  });
  it('Litljómi is never said to have an entry open, whatever the database answered, nor the reader', () => {
    expect(presentPeople(people, ['me', 'l', 'b', 'b']).map((p) => p.name)).toEqual(['Birkir Valsson']);
    expect(presentPeople(people, ['joined since']).map((p) => p.name)).toEqual([t.home.otherEditor]);
    // Without the names Litljómi can't be told from the others, so nobody is said to be there.
    expect(presentPeople({ ok: false }, ['b'])).toEqual([]);
  });
});

describe('a dated note', () => {
  it('waits from its day until somebody resolves it, however long ago that was (117.12)', () => {
    expect(isDue({ remind_on: null }, '2026-12-30')).toBe(false);
    expect(isDue({ remind_on: '2026-12-31' }, '2026-12-30')).toBe(false);
    for (const day of ['2026-12-30', '2026-12-29', '2019-01-01']) expect(isDue({ remind_on: day }, '2026-12-30')).toBe(true);
  });
  it('says how far its day is', () => {
    expect(dayDistance('2026-12-30', now)).toBe('í dag');
    expect(dayDistance('2027-01-05', now)).toBe('eftir 6 daga');
    expect(dayDistance('enginn dagur', now)).toBe('');
  });
  it('the newest stands first', () => {
    expect(newestFirst([{ place: 1 }, { place: 3 }, { place: 2 }] as Note[]).map((n) => n.place)).toEqual([3, 2, 1]);
  });
});

describe('content that goes stale (TM-03)', () => {
  it('counts from the later of the last change and the last confirmation', () => {
    expect(lastReviewed(null, null)).toBeNull();
    expect(lastReviewed('2026-03-01T10:00:00Z', null)).toEqual({ on: '2026-03-01', by: 'change' });
    expect(lastReviewed('2026-03-01T10:00:00Z', '2026-02-01')).toEqual({ on: '2026-03-01', by: 'change' });
    expect(lastReviewed('2026-03-01T10:00:00Z', '2026-03-01')).toEqual({ on: '2026-03-01', by: 'confirmation' });
  });
  it.each([
    ['2026-06-30', 6, true],
    ['2026-07-01', 6, false],
    ['2025-12-30', 12, true],
    ['2025-12-31', 12, false],
  ])('last right on %s, asked after %i months: %s', (on, months, stale) => {
    expect(isStale({ on, by: 'change' }, months, now)).toBe(stale);
  });
  it('a month with no such day ends with its last', () => {
    const march = new Date('2027-03-31T00:00:00Z');
    expect(isStale({ on: '2027-02-28', by: 'change' }, 1, march)).toBe(true);
    expect(isStale({ on: '2027-03-01', by: 'change' }, 1, march)).toBe(false);
  });
});

it('a kind of line shows a few, all of them when asked, and says how many it leaves out (117.10)', () => {
  const all = Array.from({ length: 80 }, (_, i) => i);
  expect(shownOf(all, 3, false)).toEqual({ shown: [0, 1, 2], hidden: 77 });
  expect(shownOf(all, 3, true)).toMatchObject({ hidden: 80 - LISTED });
  expect(shownOf([1, 2], 3, false)).toEqual({ shown: [1, 2], hidden: 0 });
});
