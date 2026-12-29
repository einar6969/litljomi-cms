import { expect, it } from 'vitest';
import { is } from '../is';

/** Every leaf of the text tree, with its dotted key. */
function leaves(node: unknown, key = ''): [string, unknown][] {
  if (typeof node !== 'object' || node === null) return [[key, node]];
  return Object.entries(node).flatMap(([k, v]) => leaves(v, key ? `${key}.${k}` : k));
}

it('is non-empty text for every key', () => {
  for (const [key, value] of leaves(is)) {
    expect(typeof value, key).toBe('string');
    expect((value as string).trim(), key).not.toBe('');
  }
});

// OB-04: nobody is addressed by a participle with both endings („skráð/ur“). A sentence is turned
// so that it needs neither.
it('addresses nobody as „skráð/ur“', () => {
  const split = leaves(is).filter(([, value]) => /\p{L}\/(ur|ir|inn|in|n)(?!\p{L})/u.test(String(value)));
  expect(split.map(([key]) => key)).toEqual([]);
});
