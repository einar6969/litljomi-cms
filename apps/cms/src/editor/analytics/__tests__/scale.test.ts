import { describe, expect, it } from 'vitest';
import { dateTicks, nearestDay, tipOffset, valueScale } from '../scale';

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

describe('nearestDay', () => {
  it('maps a point across the plot to the day nearest it, the first and last days at the edges', () => {
    // 31 days over 600 px: a day every 20 px.
    expect(nearestDay(0, 600, 31)).toBe(0);
    expect(nearestDay(9.9, 600, 31)).toBe(0);
    expect(nearestDay(10.1, 600, 31)).toBe(1);
    expect(nearestDay(300, 600, 31)).toBe(15);
    expect(nearestDay(600, 600, 31)).toBe(30);
  });

  it('keeps to the days there are, outside the plot too', () => {
    expect(nearestDay(-40, 600, 7)).toBe(0);
    expect(nearestDay(900, 600, 7)).toBe(6);
    expect(nearestDay(250, 600, 1)).toBe(0);
    expect(nearestDay(250, 0, 7)).toBe(6);
  });
});

describe('tipOffset', () => {
  it('puts the tooltip right of the day, and left of it where it would run past the plot', () => {
    // A 160 px tooltip, 12 px from the guide, in a 600 px plot.
    expect(tipOffset(100, 160, 600)).toBe(112);
    expect(tipOffset(428, 160, 600)).toBe(440);
    expect(tipOffset(429, 160, 600)).toBe(257);
    expect(tipOffset(600, 160, 600)).toBe(428);
  });

  it('stays inside the plot where neither side has room, and at its start when the plot is narrower', () => {
    expect(tipOffset(150, 160, 300)).toBe(140);
    expect(tipOffset(10, 160, 300)).toBe(22);
    expect(tipOffset(100, 320, 300)).toBe(0);
  });
});
