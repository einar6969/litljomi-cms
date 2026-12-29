// How an entry is named among entries of all types (editor/entry-name.ts).
import { describe, expect, it } from 'vitest';
import { getType } from '@/modules/registry';
import { entryName } from '../entry-name';

describe('entryName', () => {
  it('is the title with the label beside it, and leaves a missing title to the caller', () => {
    expect(entryName('demo', 'event', 'Þorrablót')).toEqual({ title: 'Þorrablót', typeLabel: getType('demo', 'event')!.label });
    expect(entryName('demo', 'event', null)).toEqual({ title: null, typeLabel: getType('demo', 'event')!.label });
    expect(entryName('demo', 'gone', null)).toEqual({ title: null, typeLabel: 'gone' });
  });
  it('is the label alone for a page there is one of, unless it has a title', () => {
    expect(entryName('demo', 'site-info', null)).toEqual({ title: getType('demo', 'site-info')!.label, typeLabel: null });
    expect(entryName('demo', 'site-info', 'x').title).toBe('x');
  });
});
