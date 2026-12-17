import { describe, expect, it } from 'vitest';
import { dateTicks, valueScale } from '../scale';

describe('valueScale', () => {
  it('rounds the top up to a whole step of 1, 2, 2.5 or 5 in its tens, at most four steps', () => {
    expect(valueScale(33)).toEqual({ top: 40, ticks: [0, 10, 20, 30, 40] });
    expect(valueScale(90)).toEqual({ top: 100, ticks: [0, 25, 50, 75, 100] });
    expect(valueScale(1234)).toEqual({ top: 1500, ticks: [0, 500, 1000, 1500] });
  });

  it('counts in whole numbers, and draws an empty series on a scale of one', () => {
    expect(valueScale(3)).toEqual({ top: 3, ticks: [0, 1, 2, 3] });
    expect(valueScale(1)).toEqual({ top: 1, ticks: [0, 1] });
    expect(valueScale(0)).toEqual({ top: 1, ticks: [0, 1] });
  });
});

describe('dateTicks', () => {
  it('names every day of a week', () => {
    expect(dateTicks(8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('names a day a week from today back in a month, and every other week in a quarter', () => {
    expect(dateTicks(31)).toEqual([2, 9, 16, 23, 30]);
    expect(dateTicks(91)).toEqual([6, 20, 34, 48, 62, 76, 90]);
  });
});
