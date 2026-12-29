// A12: the moves of a manually ordered type's list, as pure functions (spec §5.1).
import { describe, expect, it } from 'vitest';
import { applyMove, dropPlace, isNoMove, parsePlace, placeMove, shiftMove, stepMove, topMove } from '../entry-order';

const ids = ['a', 'b', 'c', 'd'];

describe('shiftMove', () => {
  it('is the move that puts the entry at that place, whichever way it goes', () => {
    for (let from = 0; from < ids.length; from += 1)
      for (let to = 0; to < ids.length; to += 1) {
        const move = shiftMove(ids, from, to);
        if (from === to) expect(move).toBeNull();
        else expect(applyMove(ids, move!).indexOf(ids[from]!)).toBe(to);
      }
  });

  it('is none for a place outside the list', () => {
    expect(shiftMove(ids, 0, 4)).toBeNull();
    expect(shiftMove(ids, 0, -1)).toBeNull();
    expect(shiftMove(ids, 4, 0)).toBeNull();
  });
});

describe('topMove', () => {
  it('is one move before the entry now first, from any place but the first', () => {
    expect(topMove(ids, 3)).toEqual({ entryId: 'd', targetId: 'a', place: 'before' });
    for (let from = 1; from < ids.length; from += 1) expect(applyMove(ids, topMove(ids, from)!)[0]).toBe(ids[from]);
  });

  it('is none for the first entry, and outside the list', () => {
    expect(topMove(ids, 0)).toBeNull();
    expect(topMove(ids, 4)).toBeNull();
    expect(topMove(ids, -1)).toBeNull();
    expect(topMove([], 0)).toBeNull();
  });
});

describe('placeMove', () => {
  it('is one move, relative to the entry now at that place, that puts the entry there', () => {
    // Towards the last: after the entry that stands there. Towards the first: before it.
    expect(placeMove(ids, 0, 3)).toEqual({ entryId: 'a', targetId: 'c', place: 'after' });
    expect(placeMove(ids, 3, 2)).toEqual({ entryId: 'd', targetId: 'b', place: 'before' });
    for (let from = 0; from < ids.length; from += 1)
      for (let place = 1; place <= ids.length; place += 1) {
        const move = placeMove(ids, from, place);
        if (place === from + 1) expect(move).toBeNull();
        else {
          const next = applyMove(ids, move!);
          expect(next.indexOf(ids[from]!)).toBe(place - 1);
          // The others keep their order among themselves.
          expect(next.filter((id) => id !== ids[from])).toEqual(ids.filter((id) => id !== ids[from]));
        }
      }
  });

  it('holds in a list of 200, the most a list shows', () => {
    const many = Array.from({ length: 200 }, (_, i) => `e${i + 1}`);
    expect(applyMove(many, placeMove(many, 199, 1)!).slice(0, 2)).toEqual(['e200', 'e1']);
    expect(applyMove(many, placeMove(many, 0, 200)!).slice(-2)).toEqual(['e200', 'e1']);
    expect(applyMove(many, placeMove(many, 57, 12)!)[11]).toBe('e58');
  });

  it('is none for a place outside the list, a place that is no whole number, and outside the list', () => {
    expect(placeMove(ids, 1, 0)).toBeNull();
    expect(placeMove(ids, 1, 5)).toBeNull();
    expect(placeMove(ids, 1, -1)).toBeNull();
    expect(placeMove(ids, 1, 2.5)).toBeNull();
    expect(placeMove(ids, 1, Number.NaN)).toBeNull();
    expect(placeMove(ids, 9, 1)).toBeNull();
  });
});

describe('parsePlace', () => {
  it('is the whole number typed, from 1 to the count', () => {
    expect(parsePlace('1', 58)).toBe(1);
    expect(parsePlace(' 12 ', 58)).toBe(12);
    expect(parsePlace('58', 58)).toBe(58);
    expect(parsePlace('007', 58)).toBe(7);
  });

  it('is none for anything else', () => {
    for (const text of ['', ' ', '0', '59', '-3', '2,5', '2.5', '1e1', 'þrjú', '3.', '+4', '١٢']) expect(parsePlace(text, 58)).toBeNull();
    expect(parsePlace('1', 0)).toBeNull();
  });
});

describe('applyMove', () => {
  it('puts the entry just before or just after the target', () => {
    expect(applyMove(ids, { entryId: 'd', targetId: 'a', place: 'before' })).toEqual(['d', 'a', 'b', 'c']);
    expect(applyMove(ids, { entryId: 'a', targetId: 'd', place: 'after' })).toEqual(['b', 'c', 'd', 'a']);
    expect(applyMove(ids, { entryId: 'a', targetId: 'c', place: 'before' })).toEqual(['b', 'a', 'c', 'd']);
    expect(applyMove(ids, { entryId: 'd', targetId: 'b', place: 'after' })).toEqual(['a', 'b', 'd', 'c']);
  });

  it('changes nothing for the entry itself or an id the list does not have, and never the input', () => {
    expect(applyMove(ids, { entryId: 'b', targetId: 'b', place: 'before' })).toEqual(ids);
    expect(applyMove(ids, { entryId: 'x', targetId: 'b', place: 'before' })).toEqual(ids);
    expect(applyMove(ids, { entryId: 'b', targetId: 'x', place: 'after' })).toEqual(ids);
    expect(ids).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('stepMove', () => {
  it('one place up is before the entry above; one place down is after the entry below', () => {
    expect(stepMove(ids, 2, -1)).toEqual({ entryId: 'c', targetId: 'b', place: 'before' });
    expect(stepMove(ids, 1, 1)).toEqual({ entryId: 'b', targetId: 'c', place: 'after' });
    expect(applyMove(ids, stepMove(ids, 2, -1)!)).toEqual(['a', 'c', 'b', 'd']);
    expect(applyMove(ids, stepMove(ids, 1, 1)!)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('is null at the ends and outside the list', () => {
    expect(stepMove(ids, 0, -1)).toBeNull();
    expect(stepMove(ids, 3, 1)).toBeNull();
    expect(stepMove(ids, 7, -1)).toBeNull();
    expect(stepMove([], 0, 1)).toBeNull();
  });
});

describe('dropPlace and isNoMove', () => {
  it('drops before a row in its upper half and after it in its lower half', () => {
    expect(dropPlace(100, 60, 100)).toBe('before');
    expect(dropPlace(100, 60, 129)).toBe('before');
    expect(dropPlace(100, 60, 130)).toBe('after');
    expect(dropPlace(100, 60, 159)).toBe('after');
  });

  it('knows a drop that leaves the list as it is', () => {
    expect(isNoMove(ids, { entryId: 'b', targetId: 'a', place: 'after' })).toBe(true);
    expect(isNoMove(ids, { entryId: 'b', targetId: 'c', place: 'before' })).toBe(true);
    expect(isNoMove(ids, { entryId: 'b', targetId: 'b', place: 'before' })).toBe(true);
    expect(isNoMove(ids, { entryId: 'b', targetId: 'c', place: 'after' })).toBe(false);
  });
});
