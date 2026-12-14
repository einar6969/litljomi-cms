// R16: the mapping from a refused publish's recorded issues and references to the fields named.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import { refusalCount, refusedFields } from '../publish/refusal';
import type { PublicationStatusRow } from '../publish/status';

const FIELDS: FieldDescriptor[] = [
  { key: 'title', kind: 'text', label: 'Titill', required: true, max: 120 },
  { key: 'kind', kind: 'select', label: 'Tegund færslu', required: true, options: [{ value: 'frett', label: 'Frétt' }] },
  { key: 'categories', kind: 'list', label: 'Flokkar', required: false, max: 7, of: { key: 'categories', kind: 'select', label: 'Flokkur', required: true } },
  { key: 'images', kind: 'list', label: 'Myndir', required: true, min: 1, max: 40, of: { key: 'images', kind: 'image', label: 'Mynd', required: true } },
  { key: 'gallery', kind: 'list', label: 'Fleiri myndir', required: false, min: 3, of: { key: 'gallery', kind: 'image', label: 'Mynd', required: true } },
  { key: 'heroVideo', kind: 'video', label: 'Myndband efst', required: false, still: 'optional' },
  { key: 'videos', kind: 'list', label: 'Myndbönd', required: false, of: { key: 'videos', kind: 'video', label: 'Myndband', required: true, still: 'required' } },
  { key: 'facts', kind: 'group', label: 'Staðreyndir', required: false, fields: [{ key: 'client', kind: 'text', label: 'Verkkaupi', required: false, max: 300 }] },
  { key: 'mapUrl', kind: 'link', label: 'Kort', required: false },
  { key: 'related', kind: 'reference', label: 'Tengt verk', required: false, to: ['project'] },
];
const ORDER = FIELDS.map((f) => f.key);
const r = t.publish.refusal;

const row = (error: unknown): PublicationStatusRow => ({ status: 'failed_validation', error }) as PublicationStatusRow;
const issues = (...list: [string, (string | number)[]][]) => row({ code: 'invalid_data', issues: list.map(([code, path]) => ({ code, path, message: 'SECRET message with a value' })) });
const map = (rowOf: PublicationStatusRow) => refusedFields(rowOf, FIELDS, ORDER, () => 'REF LINE');

describe('refusedFields (R16)', () => {
  it("names R16's four cases: an empty image slot, a video without a title, a video from another host, a missing choice", () => {
    const found = map(
      issues(
        ['invalid_type', ['images', 2, 'value']],
        ['too_small', ['videos', 0, 'value', 'title']],
        ['custom', ['heroVideo', 'url']],
        ['invalid_type', ['kind']],
      ),
    );
    expect(found).toEqual([
      { key: 'kind', name: 'Tegund færslu', line: r.required },
      { key: 'images', item: 2, name: 'Myndir 3', line: r.emptyItem.replace('{n}', '3') },
      { key: 'heroVideo', name: 'Myndband efst', line: t.editor.video.unknown },
      { key: 'videos', item: 0, name: 'Myndbönd 1', line: r.videoTitle },
    ]);
  });

  it('never shows an issue message or a value', () => {
    const text = JSON.stringify(map(issues(['invalid_type', ['kind']], ['too_big', ['title']], ['custom', ['mapUrl']])));
    expect(text).not.toContain('SECRET');
  });

  it("lists a list's own problems by its fewest items, and too many", () => {
    expect(map(issues(['custom', ['images']]))?.[0]?.line).toBe(r.listMinOne);
    expect(map(issues(['custom', ['gallery']]))?.[0]?.line).toBe(r.listMinMany.replace('{n}', '3'));
    expect(map(issues(['too_big', ['categories']]))?.[0]?.line).toBe(r.tooMany);
  });

  it('reads codes into our own lines: too long, not an option, a link, a still, anything else', () => {
    expect(map(issues(['too_big', ['title']]))?.[0]?.line).toBe(r.tooLong);
    expect(map(issues(['too_small', ['title']]))?.[0]?.line).toBe(r.required);
    expect(map(issues(['invalid_value', ['categories', 1, 'value']]))?.[0]).toEqual({ key: 'categories', item: 1, name: 'Flokkar 2', line: r.notAnOption });
    expect(map(issues(['custom', ['mapUrl']]))?.[0]?.line).toBe(r.invalidLink);
    expect(map(issues(['invalid_type', ['videos', 1, 'value', 'still']]))?.[0]?.line).toBe(r.videoStill);
    expect(map(issues(['too_big', ['facts', 'client']]))?.[0]).toEqual({ key: 'facts', name: 'Staðreyndir', line: r.tooLong });
    expect(map(issues(['unrecognized_keys', ['facts']]))?.[0]?.line).toBe(r.generic);
  });

  it('names each place once, in the order the form shows the fields', () => {
    const found = map(issues(['invalid_type', ['videos', 0, 'value', 'still']], ['too_small', ['videos', 0, 'value', 'title']], ['invalid_type', ['kind']], ['custom', ['heroVideo', 'url']]));
    expect(found?.map((f) => f.name)).toEqual(['Tegund færslu', 'Myndband efst', 'Myndbönd 1']);
  });

  it('names a refused reference by its field and item, with its line', () => {
    const found = map(row({ code: 'invalid_reference', refs: [{ path: '$."related"', kind: 'entry', id: 'e1', reason: 'unpublished' }, { path: '$."images"[4]."value"', kind: 'asset', id: 'a1', reason: 'not_found' }] }));
    expect(found).toEqual([
      { key: 'images', item: 4, name: 'Myndir 5', line: 'REF LINE' },
      { key: 'related', name: 'Tengt verk', line: 'REF LINE' },
    ]);
  });

  it('is null where no field can be named: another state, an outdated draft, a missing file, no slug, an unknown field', () => {
    expect(refusedFields(null, FIELDS, ORDER, () => null)).toBeNull();
    expect(map({ status: 'committed', error: null } as PublicationStatusRow)).toBeNull();
    expect(map(row({ code: 'draft_outdated' }))).toBeNull();
    expect(map(row({ code: 'asset_missing' }))).toBeNull();
    expect(map(row({ code: 'slug_required' }))).toBeNull();
    expect(map(issues(['invalid_type', ['gone']]))).toBeNull();
    expect(map(row({ code: 'invalid_data', issues: 'nope' }))).toBeNull();
  });
});

describe('refusalCount', () => {
  it('takes the singular after 1, 21 and 101, but not 11', () => {
    expect(refusalCount(1)).toBe(r.countOne.replace('{n}', '1'));
    expect(refusalCount(2)).toBe(r.countMany.replace('{n}', '2'));
    expect(refusalCount(11)).toBe(r.countMany.replace('{n}', '11'));
    expect(refusalCount(21)).toBe(r.countOne.replace('{n}', '21'));
  });
});
