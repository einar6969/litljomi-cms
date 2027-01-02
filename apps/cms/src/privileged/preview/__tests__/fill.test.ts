import { describe, expect, it } from 'vitest';
import {
  boolean,
  date,
  datetime,
  defineType,
  group,
  image,
  link,
  list,
  number,
  reference,
  richText,
  select,
  text,
  video,
  type AnyFieldKind,
  type ProjectionContext,
  type PublicAsset,
} from '@litljomi/cms-schema';
import { validate } from '@/lib/publish-validation';
import { fillDraft, greyFrame } from '../fill';

// How an unfinished draft is projected for its preview (architecture §7.5; decision 117.8), kind by kind:
// a missing text or picture is marked, everything else the publish validator refuses is still refused.

const ctx: ProjectionContext = { asset: () => null, entry: () => null };
const ASSET = '2d7f6e3a-4b5c-4d6e-8f9a-1b2c3d4e5f6a';
const typeOf = (fields: Record<string, AnyFieldKind>) =>
  defineType({ name: 'thing', version: 1, label: 'Thing', fields: { ...fields, title: text({ label: 'Titill' }) }, preview: { title: 'title' }, orderBy: 'title' });
const fill = (field: AnyFieldKind, data: Record<string, unknown>) => {
  const type = typeOf({ f: field });
  // What is filled is exactly what publishing refuses.
  expect(validate(type, data)).not.toBeNull();
  return fillDraft(type, data).project(ctx).f;
};
/** The top-level fields a draft is refused by, or null when it is not. */
const refused = (field: AnyFieldKind, data: Record<string, unknown>): PropertyKey[] | null => {
  try {
    fillDraft(typeOf({ f: field }), data).project(ctx);
    return null;
  } catch (error) {
    return [...new Set((error as { issues: { path: PropertyKey[] }[] }).issues.map((i) => i.path[0]!))];
  }
};
const frame = (label: string, width = 1600, height = 1067): PublicAsset => greyFrame(label, { width, height });
const paragraph = (words: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }] });

describe('a gap that is filled', () => {
  it.each([[{}], [{ f: null }], [{ f: '' }]])('a missing text says its own label (%j)', (data) => {
    expect(fill(text({ label: 'Fyrirsögn', required: true }), data)).toBe('[Vantar: Fyrirsögn]');
  });

  it('the label stands as the module wrote it, whatever it holds, and however short the field', () => {
    expect(fill(text({ label: "Ár ($&, $1) <b>", required: true, max: 4 }), {})).toBe("[Vantar: Ár ($&, $1) <b>]");
  });

  it('a missing rich text is one paragraph that says so', () => {
    expect(fill(richText({ label: 'Texti', required: true }), {})).toEqual(paragraph('[Vantar: Texti]'));
  });

  it('a table without the caption that publishing requires says so, and its gap leads to the text it is in', () => {
    const table = (caption: string) => ({ type: 'table', attrs: { caption, headingRow: true, headingColumn: false }, content: [{ type: 'tableRow', content: [{ type: 'tableCell' }] }] });
    const f = richText({ label: 'Texti', tables: true });
    const dropped = { type: 'image', attrs: { asset: { _ref: ASSET, _kind: 'asset' }, alt: '' } };
    const draft = { f: { type: 'doc', content: [dropped, table(''), table('Verð'), table(' ')] } };
    expect(fill(f, draft)).toEqual({ type: 'doc', content: [table('[Vantar: Heiti töflu]'), table('Verð'), table('[Vantar: Heiti töflu]')] });
    expect(fillDraft(typeOf({ f }), draft).gaps).toEqual([1, 2].map(() => ({ path: 'f', label: 'Heiti töflu', text: '[Vantar: Heiti töflu]' })));
    expect(draft.f.content[1]).toEqual(table(''));
    // Without the option it is refused, as publishing refuses it.
    expect(refused(richText({ label: 'Texti' }), draft)).toEqual(['f']);
  });

  it('a missing picture is a grey frame, in the first shape the site cuts it to', () => {
    expect(fill(image({ label: 'Andlitsmynd', required: true }), {})).toEqual(frame('[Vantar: Andlitsmynd]'));
    const frames = [{ label: 'Tölva', width: 4, height: 3 }, { label: 'Sími', width: 1, height: 1 }];
    expect(fill(image({ label: 'Mynd', required: true, frames }), {})).toMatchObject({ width: 1600, height: 1200, alt: '[Vantar: Mynd]' });
    expect(fill(image({ label: 'Mynd', required: true, frames: [{ label: 'Sími', width: 9, height: 16 }] }), {})).toMatchObject({ width: 900, height: 1600 });
  });

  it('the frame is a file of its own shape, inside its address, so nothing is fetched or uploaded', () => {
    const { url, mime, width, height } = greyFrame('x', { width: 4, height: 3 });
    expect(mime).toBe('image/svg+xml');
    const [head, body] = url.split(',') as [string, string];
    expect(head).toBe('data:image/svg+xml;base64');
    const svg = Buffer.from(body, 'base64').toString();
    expect(svg).toContain(`width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`);
    expect(svg).not.toContain('x</');
  });

  it('inside a group: only what the group requires, with the rest as it was written', () => {
    const g = group({ label: 'Heimilisfang', required: true, fields: { line1: text({ label: 'Gata', required: true }), line2: text({ label: 'Staður' }) } });
    expect(fill(g, { f: { line2: 'Reykjavík' } })).toEqual({ line1: '[Vantar: Gata]', line2: 'Reykjavík' });
    expect(fill(g, {})).toEqual({ line1: '[Vantar: Gata]', line2: null });
  });

  it('inside a list: an item with nothing in it, whatever its own field says of being required', () => {
    expect(fill(list(text({ label: 'Atriði' }), { label: 'Listi' }), { f: [{ _key: 'a', value: 'Eitt' }, { _key: 'b', value: '' }, { _key: 'c', value: null }] })).toEqual([
      { _key: 'a', value: 'Eitt' },
      { _key: 'b', value: '[Vantar: Atriði]' },
      { _key: 'c', value: '[Vantar: Atriði]' },
    ]);
    expect(fill(list(image({ label: 'Mynd' }), { label: 'Myndir' }), { f: [{ _key: 'a', value: null }] })).toEqual([{ _key: 'a', value: frame('[Vantar: Mynd]') }]);
  });

  it('a list with too few texts or pictures gets the ones it lacks, named by the list', () => {
    const images = list(image({ label: 'Mynd' }), { label: 'Myndir', required: true });
    expect(fill(images, {})).toEqual([{ _key: 'vantar-1', value: frame('[Vantar: Myndir]') }]);
    expect(fill(images, { f: [] })).toHaveLength(1);
    expect(fill(list(text({ label: 'Atriði' }), { label: 'Þjónusta', min: 3 }), { f: [{ _key: 'vantar-1', value: 'Eitt' }] })).toEqual([
      { _key: 'vantar-1', value: 'Eitt' },
      { _key: 'vantar-2', value: '[Vantar: Þjónusta]' },
      { _key: 'vantar-3', value: '[Vantar: Þjónusta]' },
    ]);
  });

  it('a video that is there: its missing title, and its still where the field asks for one', () => {
    const VIDEO = { url: 'https://youtu.be/dQw4w9WgXcQ', title: '', still: null };
    const shown = { provider: 'youtube', id: 'dQw4w9WgXcQ', title: '[Vantar: Titill myndbandsins]' };
    expect(fill(video({ label: 'F' }), { f: VIDEO })).toMatchObject({ ...shown, still: null });
    expect(fill(video({ label: 'F', still: 'required' }), { f: VIDEO })).toMatchObject({ ...shown, still: frame('[Vantar: Kyrrmynd]', 1600, 900) });
    expect(fill(list(video({ label: 'F' }), { label: 'Myndbönd' }), { f: [{ _key: 'a', value: VIDEO }] })).toMatchObject([{ _key: 'a', value: shown }]);
  });

  it('a list of groups, to the bottom', () => {
    const facts = list(group({ label: 'Atriði', fields: { label: text({ label: 'Heiti', required: true }), photo: image({ label: 'Mynd', required: true }), note: text({ label: 'Nóta' }) } }), { label: 'Staðreyndir', required: true });
    expect(fill(facts, { f: [{ _key: 'a', value: { note: 'x' } }] })).toEqual([{ _key: 'a', value: { label: '[Vantar: Heiti]', photo: frame('[Vantar: Mynd]'), note: 'x' } }]);
    expect(fill(facts, {})).toEqual([{ _key: 'vantar-1', value: { label: '[Vantar: Heiti]', photo: frame('[Vantar: Mynd]'), note: null } }]);
  });
});

describe('what is still refused, by its field', () => {
  const VIDEO = { url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Kynning', still: null };
  it.each<[string, AnyFieldKind, unknown]>([
    ['a missing date', date({ label: 'F', required: true }), null],
    ['a missing date and time', datetime({ label: 'F', required: true }), null],
    ['a missing number', number({ label: 'F', required: true }), null],
    ['a missing answer', boolean({ label: 'F', required: true }), null],
    ['a missing choice', select({ label: 'F', required: true, options: [{ value: 'a', label: 'A' }] }), null],
    ['a missing link', link({ label: 'F', required: true }), null],
    ['a missing reference', reference({ label: 'F', required: true, to: ['thing'] }), null],
    ['a missing video', video({ label: 'F', required: true }), null],
    ['a video without an address', video({ label: 'F' }), { ...VIDEO, url: '' }],
    ['a video with an address that is none, its title missing too', video({ label: 'F' }), { ...VIDEO, url: 'https://a.test/', title: '' }],
    ['a text that is too long', text({ label: 'F', required: true, max: 3 }), 'fjórir'],
    ['a text in the wrong form', text({ label: 'F' }), 'tvær\nlínur'],
    ['a number out of range', number({ label: 'F', max: 3 }), 4],
    ['an address that is none', link({ label: 'F' }), { href: 'javascript:alert(1)' }],
    ['a picture of the wrong form', image({ label: 'F', required: true }), { _ref: 'x', _kind: 'asset', alt: '' }],
    ['a rich text of the wrong form', richText({ label: 'F', required: true }), 'texti'],
    ['a group with a missing date in it', group({ label: 'F', required: true, fields: { t: text({ label: 'T', required: true }), d: date({ label: 'D', required: true }) } }), { t: 'x' }],
    ['a missing group nothing in it can mark', group({ label: 'F', required: true, fields: { t: text({ label: 'T' }) } }), null],
    ['a group that is no group', group({ label: 'F', required: true, fields: { t: text({ label: 'T', required: true }) } }), 'x'],
    ['a list too short of references', list(reference({ label: 'R', to: ['thing'] }), { label: 'F', required: true }), []],
    ['an empty reference in a list', list(reference({ label: 'R', to: ['thing'] }), { label: 'F' }), [{ _key: 'a', value: null }]],
    ['a list too long', list(text({ label: 'T' }), { label: 'F', max: 1 }), [{ _key: 'a', value: 'x' }, { _key: 'b', value: 'y' }]],
    ['a list with one key twice', list(text({ label: 'T' }), { label: 'F' }), [{ _key: 'a', value: 'x' }, { _key: 'a', value: '' }]],
    ['a list item of the wrong form', list(text({ label: 'T' }), { label: 'F' }), ['x']],
    ['a list of groups that need a link', list(group({ label: 'G', fields: { t: text({ label: 'T', required: true }), url: link({ label: 'U', required: true }) } }), { label: 'F', required: true }), []],
  ])('%s', (_name, field, value) => {
    expect(refused(field, { f: value })).toEqual(['f']);
  });

  it('only what blocks is named, not what is marked', () => {
    const type = typeOf({ a: text({ label: 'A', required: true }), b: date({ label: 'B', required: true }) });
    expect(() => fillDraft(type, {}).project(ctx)).toThrow(/cannot project thing: b: /);
    expect(() => fillDraft(type, {}).project(ctx)).not.toThrow(/ a: /);
  });

  it('data that is no document', () => {
    expect(() => fillDraft(typeOf({ f: text({ label: 'F', required: true }) }), 'x').project(ctx)).toThrow();
    expect(() => fillDraft(typeOf({ f: text({ label: 'F', required: true }) }), null).project(ctx)).toThrow();
  });
});

describe('the rest of the draft', () => {
  it('a draft that lacks nothing is projected as a release projects it, and is not touched', () => {
    const type = typeOf({ f: image({ label: 'F', required: true }), l: link({ label: 'L' }) });
    const asset: PublicAsset = { id: ASSET, url: 'https://m.test/a.jpg', width: 8, height: 6, mime: 'image/jpeg', alt: '', focal: null, caption: null, credit: null };
    const data = Object.freeze({ title: 'T', f: { _ref: ASSET, _kind: 'asset', alt: 'Alt' }, l: { href: 'https://m.test' }, unknown: 1 });
    const filled = fillDraft(type, data);
    expect(filled.title).toBe('T');
    expect(filled.project({ asset: () => asset, entry: () => null })).toEqual({ title: 'T', f: { ...asset, alt: 'Alt' }, l: { href: 'https://m.test/' } });
  });

  it('a picture that is chosen and cannot be found stays empty: nothing claims it is missing', () => {
    expect(fillDraft(typeOf({ f: image({ label: 'F', required: true }) }), { f: { _ref: ASSET, _kind: 'asset', alt: 'Alt' } }).project(ctx).f).toBeNull();
  });

  it('the name of an entry without one says so; an optional one stays empty', () => {
    const named = defineType({ name: 'named', version: 1, label: 'N', fields: { name: text({ label: 'Nafn', required: true }) }, preview: { title: 'name' }, orderBy: 'name' });
    expect(fillDraft(named, {}).title).toBe('[Vantar: Nafn]');
    expect(fillDraft(typeOf({ f: text({ label: 'F' }) }), {}).title).toBeNull();
  });
});
