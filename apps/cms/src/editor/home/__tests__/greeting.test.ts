// The start page's greeting (HomeView `greeting`): by the hour in Reykjavík, whatever zone the
// server runs in, and the same at any hour for an account without a name.
import { describe, expect, it } from 'vitest';
import { greeting } from '../HomeView';

// Iceland is on UTC all year, so an instant's UTC time is Reykjavík's.
const at = (time: string) => new Date(`2026-07-01T${time}Z`);

describe('the start page greeting', () => {
  it.each([
    ['00:00:00', 'Gaman að sjá þig, Einar.'],
    ['04:59:59', 'Gaman að sjá þig, Einar.'],
    ['05:00:00', 'Góðan daginn, Einar.'],
    ['17:59:59', 'Góðan daginn, Einar.'],
    ['18:00:00', 'Gott kvöld, Einar.'],
    ['23:59:59', 'Gott kvöld, Einar.'],
  ])('at %s is „%s“', (time, expected) => {
    expect(greeting('Einar', at(time))).toBe(expected);
  });

  it.each(['02:00:00', '12:00:00', '20:00:00'])('without a name at %s is „Góðan daginn.“', (time) => {
    expect(greeting(null, at(time))).toBe('Góðan daginn.');
  });
});
