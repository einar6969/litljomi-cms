// Everything in the editor that reads a rich text, over inline code, a table and a component (decision
// 122.4): the conflict view, the comparison of versions, the copy's checks, „XX“, and a refused publish.
import { defineType, richText, text } from '@litljomi/cms-schema';
import { richTextExtensions } from '@litljomi/rich-text/editor';
import { getSchema } from '@tiptap/react';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { validate } from '@/lib/publish-validation';
import { changedFields } from '../form/conflict';
import { placesToCheck } from '../form/copy-checks';
import { describeFields, type FieldDescriptor } from '../form/descriptors';
import { placeholderRanges } from '../form/placeholder-marks';
import { fetchable, markChanges, onlyTablesDiffer, valueText } from '../form/version-differences';
import { refsOf } from '../form/version-refs';
import { placeholdersInRichText } from '../publish/checks';
import { problemOf } from '../publish/refusal';

const ASSET = '22222222-2222-4222-8222-222222222222';
const ENTRY = '11111111-1111-4111-8111-111111111111';
const COMPONENTS = [{ name: 'chart', label: 'Verðþróun', choices: [{ value: 'bars', label: 'Súlur' }, { value: 'line', label: 'Lína' }] }, { name: 'map', label: 'Kort' }];
const type = defineType({ name: 'a', version: 1, label: 'A', fields: { title: text({ label: 'Titill' }), body: richText({ label: 'Texti', code: true, tables: true, components: COMPONENTS }) }, preview: { title: 'title' }, orderBy: 'title' });
const fields = describeFields(type);
const body = fields.find((f) => f.key === 'body')!;

const doc = (...content: unknown[]) => ({ type: 'doc', content });
const words = (value: string, ...marks: unknown[]) => ({ type: 'text', text: value, ...(marks.length > 0 ? { marks } : {}) });
const para = (...content: unknown[]) => ({ type: 'paragraph', content });
const cell = (...content: unknown[]) => (content.length > 0 ? { type: 'tableCell', content } : { type: 'tableCell' });
const table = (rows: unknown[][], attrs: object = {}) => ({ type: 'table', attrs: { caption: 'Verð', headingRow: false, headingColumn: false, ...attrs }, content: rows.map((content) => ({ type: 'tableRow', content })) });
const component = (name: string, choice?: string) => ({ type: 'component', attrs: { name, ...(choice ? { choice } : {}) } });
const CODE = { type: 'code' };

it('the descriptor carries the three options, and nothing of them where they are off', () => {
  expect(body).toMatchObject({ code: true, tables: true, components: COMPONENTS });
  const plain = defineType({ name: 'a', version: 1, label: 'A', fields: { title: text({ label: 'T' }), body: richText({ label: 'B' }) }, preview: { title: 'title' }, orderBy: 'title' });
  expect(describeFields(plain)[1]).toEqual({ key: 'body', kind: 'richText', label: 'B', required: false });
});

describe('a conflict', () => {
  it('shows a table by its words and a component by its label and its choice', () => {
    const mine = doc(table([[cell(words('a', CODE)), cell()]]), component('chart', 'bars'));
    const theirs = doc(table([[cell(words('b')), cell()]]), component('chart', 'line'));
    expect(changedFields(fields, { body: mine }, { body: theirs })).toEqual([{ key: 'body', label: 'Texti', mine: 'Verð\na | \n\n[Innskot: Verðþróun, Súlur]', theirs: 'Verð\nb | \n\n[Innskot: Verðþróun, Lína]' }]);
  });
  it('one the module no longer has goes by its name; inside a list too', () => {
    const list: FieldDescriptor = { key: 'l', kind: 'list', label: 'L', required: false, of: body };
    expect(changedFields([list], { l: [{ _key: 'k', value: doc(component('gone')) }] }, { l: [{ _key: 'k', value: doc(component('map')) }] })).toEqual([{ key: 'l', label: 'L', mine: '1. [Innskot: gone]', theirs: '1. [Innskot: Kort]' }]);
  });
});

describe('a comparison of versions', () => {
  it('says a text with them in words', () => {
    expect(valueText(body, doc(para(words('Settu '), words('www', CODE)), table([[cell(words('a')), cell(words('b'))]]), component('map')), {})).toBe('Settu www\n\nVerð\na | b\n\n[Innskot: Kort]');
  });
  it('tells a change that the words don’t show: code, headings, and a link in a cell', () => {
    const of = (a: unknown, b: unknown) => markChanges(doc(a), doc(b));
    expect(of(para(words('www')), para(words('www', CODE)))).toEqual({ links: false, format: true });
    expect(of(table([[cell(words('a'))]]), table([[cell(words('a'))]], { headingRow: true }))).toEqual({ links: false, format: true });
    expect(of(table([[cell(words('a'))]]), table([[cell(words('a', { type: 'link', attrs: { href: '/a' } }))]]))).toEqual({ links: true, format: false });
    // The caption is text, and is not said twice.
    expect(of(table([[cell(words('a'))]]), table([[cell(words('a'))]], { caption: 'Annað' }))).toEqual({ links: false, format: false });
    expect(of(table([[cell(words('a'))]]), table([[cell(words('a'))]]))).toEqual({ links: false, format: false });
  });
  it('tells a table of another shape, or words in another cell, where the words read the same', () => {
    const body = (rows: unknown[][]) => doc(table(rows));
    const [ab, c] = [cell(words('a | b')), cell(words('c'))];
    for (const [a, b] of [
      [[[c]], [[c], [cell()]]],
      [[[c], [c]], [[c], [cell()], [c]]],
      [[[cell(), cell()], [cell(), cell()]], [[cell(), cell(), cell()], [cell(), cell(), cell()]]],
      [[[ab, c]], [[cell(words('a')), cell(words('b | c'))]]],
    ] as [unknown[][], unknown[][]][]) {
      expect(markChanges(body(a), body(b))).toEqual({ links: false, format: true });
      const [field] = changedFields(fields, { body: body(a) }, { body: body(b) });
      // The conflict view says it only where its words don't.
      expect(onlyTablesDiffer(field!, body(a), body(b))).toBe(field!.mine === field!.theirs);
    }
    // Other words are seen, and nothing more is said of them, however little differs; nor of a text without tables.
    for (const [a, b] of [['1,5', '15'], ['Opið, lokað', 'Opið lokað'], ['a "b"', 'a b'], ['a|b', 'ab']] as const) expect(markChanges(body([[cell(words(a)), c]]), body([[cell(words(b)), c]])), a).toEqual({ links: false, format: false });
    expect(markChanges(body([[c]]), body([[cell(words('d'))]]))).toEqual({ links: false, format: false });
    expect(markChanges(doc(para(words('ab'))), doc(para(words('a')), para(words('b'))))).toEqual({ links: false, format: false });
  });
  it('finds what a cell links to, so a field with a deleted entry in one is not offered by itself', () => {
    const value = doc(table([[cell(words('a', { type: 'link', attrs: { entry: { _ref: ENTRY, _kind: 'entry' } } })), cell(words('b', { type: 'link', attrs: { asset: { _ref: ASSET, _kind: 'asset' } } }))]]), component('map'));
    expect(refsOf(value)).toEqual({ images: [], documents: [ASSET], entries: [ENTRY] });
    const compared = (state: 'live' | 'gone') => ({ version: { body: value }, draft: { body: null }, files: { [ASSET]: { state: 'live', url: null } }, entries: { [ENTRY]: state === 'live' ? { state, title: 'x' } : { state } } }) as never;
    expect(fetchable(body, compared('gone'))).toBe('gone');
    expect(fetchable(body, compared('live'))).toBe('ok');
  });
});

it('a copy asks to have a text looked over when a table or a component is all it holds, and not for empty cells alone', () => {
  const places = (value: unknown) => placesToCheck(fields, 'title', { title: '', body: value });
  expect(places(doc(component('map')))).toEqual([['body']]);
  expect(places(doc(table([[cell(words('a'))]], { caption: '' })))).toEqual([['body']]);
  expect(places(doc(table([[cell()]])))).toEqual([['body']]);
  expect(places(doc(table([[cell(), cell()]], { caption: '' }), { type: 'paragraph' }))).toEqual([]);
});

it('„XX“ is found in a cell and a caption, by the question and by the mark in the text alike', () => {
  const value = doc(table([[cell(words('XX')), cell(words('kr. '), words('XX', CODE))]], { caption: 'Verð XX' }), component('map'));
  expect(placeholdersInRichText(value)).toBe(3);
  const ranges = placeholderRanges(getSchema(richTextExtensions({ code: true, tables: true, components: ['map'] })).nodeFromJSON(value));
  expect([ranges.inline.length, ranges.images.length]).toEqual([2, 1]);
});

it('a refused publish says what to fix', () => {
  const line = (value: unknown) => (validate(type, { title: 'x', body: value })!.issues as { code: string; path: (string | number)[] }[]).map((issue) => problemOf(body, issue));
  const r = t.publish.refusal;
  expect(line(doc(table([[cell()]], { caption: '' })))).toEqual([{ line: r.tableCaption, missing: true }]);
  expect(line(doc(component('gone')))).toEqual([{ line: r.componentGone, missing: false }]);
  expect(line(doc(component('chart')))).toEqual([{ line: r.componentChoice, missing: false }]);
});
