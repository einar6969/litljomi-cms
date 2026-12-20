// The start page's greeting (HomeView `greeting`): by the hour in Reykjavík, whatever zone the
// server runs in, with the account's given name or without one.
import { describe, expect, it } from 'vitest';
import { greeting } from '../HomeView';

// Iceland is on UTC all year, so an instant's UTC time is Reykjavík's.
const at = (time: string) => new Date(`2026-07-01T${time}Z`);

describe('the start page greeting', () => {
  it.each([
    ['00:00:00', 'Gaman að sjá þig'],
    ['04:59:59', 'Gaman að sjá þig'],
    ['05:00:00', 'Góðan daginn'],
    ['17:59:59', 'Góðan daginn'],
    ['18:00:00', 'Gott kvöld'],
    ['23:59:59', 'Gott kvöld'],
  ])('at %s is „%s“, with a name and without', (time, words) => {
    expect(greeting('Einar', at(time))).toBe(`${words}, Einar.`);
    expect(greeting(null, at(time))).toBe(`${words}.`);
  });
});
