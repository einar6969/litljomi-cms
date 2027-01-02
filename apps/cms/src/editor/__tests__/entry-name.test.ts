// How an entry is named among entries of all types (editor/entry-name.ts).
import { describe, expect, it } from 'vitest';
import { getType } from '@/modules/registry';
import { t } from '@/i18n/is';
import { entryName, nameInText } from '../entry-name';

describe('entryName', () => {
  it('is the title with the label beside it, and leaves a missing title to the caller', () => {
    expect(entryName('demo', 'event', 'Þorrablót')).toEqual({ title: 'Þorrablót', typeLabel: getType('demo', 'event')!.label });
    expect(entryName('demo', 'event', null)).toEqual({ title: null, typeLabel: getType('demo', 'event')!.label });
    expect(entryName('demo', 'gone', null)).toEqual({ title: null, typeLabel: 'gone' });
  });
  it('is the label alone for a page there is one of, whatever text it holds', () => {
    for (const title of [null, 'x']) expect(entryName('demo', 'site-info', title)).toEqual({ title: getType('demo', 'site-info')!.label, typeLabel: null });
  });
});

it('is one name in a sentence, „Án titils“ for an entry without a title', () => {
  const said = (type: string, title: string | null) => nameInText('demo', { type, title });
  expect([said('event', 'Þorrablót'), said('event', null), said('event', ' '), said('site-info', 'x')]).toEqual(['Þorrablót', t.entries.untitled, t.entries.untitled, getType('demo', 'site-info')!.label]);
});
