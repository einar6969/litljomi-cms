// R16: the mapping from a refused publish's recorded issues and references to the fields named.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';
import { refusalCount, refusedFields, renumbered } from '../publish/refusal';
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
      { key: 'images', item: 2, name: 'Myndir 3', line: r.emptyItem.replace('{n}', '3'), numbered: true },
      { key: 'heroVideo', name: 'Myndband efst', line: t.editor.video.unknown },
      { key: 'videos', item: 0, name: 'Myndbönd 1', line: r.videoTitle },
    ]);
  });

  it('names the control inside a group that its line is about, wherever its item stands now, and none when the item is gone', () => {
    const video = (key: string) => ({ _key: key, value: { provider: 'youtube', url: '', title: '' } });
    const fields: FieldDescriptor[] = [
      { key: 'program', kind: 'group', label: 'Dagskrá', required: false, fields: [
        { key: 'intro', kind: 'text', label: 'Inngangur', required: true },
        { key: 'videos', kind: 'list', label: 'Myndbönd', required: false, of: { key: 'videos', kind: 'video', label: 'Myndband', required: true } },
        { key: 'related', kind: 'list', label: 'Tengt', required: false, of: { key: 'related', kind: 'reference', label: 'Tengt', required: true, to: ['event'] } },
      ] },
    ];
    const then = { program: { videos: [video('a'), video('b')], related: [{ _key: 'r', value: { id: 'x' } }] } };
    const now = { program: { videos: [video('b'), video('a')], related: then.program.related } };
    const at = (refusal: PublicationStatusRow, data: Record<string, unknown>) => refusedFields(refusal, fields, ['program'], () => 'REF LINE', data, then)?.map((f) => [f.line, f.at]);
    const two = issues(['custom', ['program', 'videos', 1, 'value', 'url']], ['invalid_type', ['program', 'intro']]);
    expect(at(two, now)).toEqual([[t.editor.video.unknown, { control: 'field-program-videos-b-url', item: 'b' }]]);
    expect(at(two, { program: { videos: [video('a')] } })).toEqual([[t.editor.video.unknown, undefined]]);
    expect(at(issues(['invalid_type', ['program']]), now)).toEqual([[r.required, { control: 'field-program' }]]);
    const reference = row({ code: 'invalid_reference', refs: [{ path: '$."program"."related"[0]."value"', kind: 'entry', id: '00000000-0000-4000-8000-0000000000a1', reason: 'unpublished' }] });
    expect(at(reference, now)).toEqual([['REF LINE', { control: 'field-program-related-r', item: 'r' }]]);
  });

  it('never shows an issue message or a value', () => {
    const text = JSON.stringify(map(issues(['invalid_type', ['kind']], ['too_big', ['title']], ['invalid_union', ['mapUrl']])));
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
    // A select refuses an unlisted value with a refinement.
    expect(map(issues(['custom', ['categories', 1, 'value']]))?.[0]).toEqual({ key: 'categories', item: 1, name: 'Flokkar 2', line: r.notAnOption });
    expect(map(issues(['custom', ['kind']]))?.[0]?.line).toBe(r.notAnOption);
    // A link: its address's own rule says it is not valid; a union failing as a whole says only "check it".
    expect(map(issues(['custom', ['mapUrl', 'href']]))?.[0]?.line).toBe(r.invalidLink);
    expect(map(issues(['invalid_union', ['mapUrl']]))?.[0]?.line).toBe(r.generic);
    expect(map(issues(['invalid_type', ['videos', 1, 'value', 'still']]))?.[0]?.line).toBe(r.videoStill);
    // A video's title too long is not "needs a title"; a still of the wrong shape is not "needs a still".
    expect(map(issues(['too_big', ['videos', 0, 'value', 'title']]))?.[0]?.line).toBe(r.tooLong);
    expect(map(issues(['custom', ['videos', 0, 'value', 'still', '_ref']]))?.[0]?.line).toBe(r.generic);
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
    // Part of it in no field the form has: no count that would leave it out.
    expect(map(issues(['invalid_type', ['kind']], ['invalid_type', ['gone']]))).toBeNull();
    expect(map(issues(['invalid_type', ['kind']], ['unrecognized_keys', []]))).toBeNull();
    expect(map(row({ code: 'invalid_reference', refs: [{ path: '$."gone"', kind: 'entry', id: 'e1', reason: 'unpublished' }] }))).toBeNull();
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

describe('renumbered', () => {
  it("names an item again at its place now, and an empty item's line with it", () => {
    const [f] = map(issues(['invalid_type', ['images', 2, 'value']]))!;
    expect(renumbered(f!, 'Myndir', 0)).toMatchObject({ item: 0, name: 'Myndir 1', line: r.emptyItem.replace('{n}', '1') });
    const [g] = map(issues(['custom', ['categories', 1, 'value']]))!;
    expect(renumbered(g!, 'Flokkar', 4)).toMatchObject({ name: 'Flokkar 5', line: r.notAnOption });
  });
});
