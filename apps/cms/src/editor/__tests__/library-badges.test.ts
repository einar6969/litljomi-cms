import { describe, expect, it } from 'vitest';
import { newest, paceOf } from '../media/use-library-badges';
import type { FileRow } from '../media/publication-state';

const row = (id: string, version: number, state: FileRow['state']): FileRow => ({ asset_id: id, version, tracked: true, state, changed_at: null, read_at: null, confirmed_at: null });

describe('the library badges’ reads', () => {
  it('keeps a row this page read of a later version over an older server read, and takes the server\'s otherwise', () => {
    const client = new Map([['a', row('a', 4, null)], ['b', row('b', 2, 'pending')], ['c', row('c', 1, 'pending')]]);
    expect(newest([row('a', 3, 'pending'), row('b', 2, null)], client)).toEqual([row('a', 4, null), row('b', 2, null), row('c', 1, 'pending')]);
  });

  it('reads soon while one is on its way, seldom only while one is late and still tried, and not for one tried no more', () => {
    expect(paceOf([row('a', 1, 'pending'), row('b', 1, 'problem')])).toBe('soon');
    expect(paceOf([row('b', 1, 'problem')])).toBe('seldom');
    expect(paceOf([row('b', 1, 'unconfirmed'), row('c', 1, 'unchecked'), row('d', 1, null)])).toBe(false);
    expect(paceOf([{ ...row('e', 1, 'pending'), tracked: false }])).toBe(false);
  });
});
