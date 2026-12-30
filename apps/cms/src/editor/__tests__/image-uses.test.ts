// One use of an image in an entry's document (editor/media/image-uses.ts; decision 116).
import { describe, expect, it } from 'vitest';
import { answerUse, stepsOf, withFile, withoutAlts } from '../media/image-uses';

const use = (ref: string, more: object = { alt: '' }) => ({ _ref: ref, _kind: 'asset', ...more });
const doc = () => ({
  title: 'Haust',
  alt: 'Þetta er reitur sem heitir alt',
  image: use('a'),
  gallery: [{ _key: 'k1', value: use('b', { alt: 'Brauð' }) }, { _key: 'k2', value: use('a') }],
  body: { type: 'doc', content: [{ type: 'paragraph' }, { type: 'image', attrs: { asset: use('a', {}), alt: '', caption: 'Myndatexti' } }] },
});

describe('stepsOf', () => {
  it("reads the database's paths, a key with a quote or a dot included", () => {
    expect(stepsOf('$."body"."content"[3]."attrs"."asset"')).toEqual(['body', 'content', 3, 'attrs', 'asset']);
    expect(stepsOf('$."a\\"b"."c.d"')).toEqual(['a"b', 'c.d']);
  });
  it.each(['', '$', 'body', '$.body', '$."a"x', '$[x]', '$."a"[-1]'])('takes nothing else (%s)', (path) => expect(stepsOf(path)).toBeNull());
});

describe('answerUse', () => {
  it('writes the text at that use alone, and leaves what it was given as it was', () => {
    const before = doc();
    const after = answerUse(before, '$."gallery"[1]."value"', 'a', { alt: 'Rúgbrauð' });
    expect(after).toEqual({ ...doc(), gallery: [{ _key: 'k1', value: use('b', { alt: 'Brauð' }) }, { _key: 'k2', value: use('a', { alt: 'Rúgbrauð' }) }] });
    expect(before).toEqual(doc());
  });
  it("writes an image in a text at the image, beside its file, and keeps its caption", () => {
    const after = answerUse(doc(), '$."body"."content"[1]."attrs"."asset"', 'a', { alt: 'Ofn' }) as ReturnType<typeof doc>;
    expect(after.body.content[1]).toEqual({ type: 'image', attrs: { asset: use('a', {}), alt: 'Ofn', caption: 'Myndatexti' } });
  });
  it('marks a decoration with an empty text, and a text takes the mark away', () => {
    expect(answerUse(doc(), '$."image"', 'a', { decorative: true })).toMatchObject({ image: { alt: '', decorative: true } });
  });
  it.each([
    ['another image stands there', '$."gallery"[0]."value"', 'a'],
    ['nothing stands there', '$."gallery"[7]."value"', 'a'],
    ['it is not an image', '$."title"', 'a'],
    ['it has a text already', '$."gallery"[0]."value"', 'b'],
    ['the path climbs to what every object has', '$."__proto__"', 'a'],
  ])('is gone when %s', (_why, path, id) => expect(answerUse(doc(), path, id, { alt: 'x' })).toBe('gone'));
  it('is the same when it has that very answer already', () => {
    expect(answerUse({ image: use('a', { alt: 'x' }) }, '$."image"', 'a', { alt: 'x' })).toBe('same');
    expect(answerUse({ image: use('a', { alt: '', decorative: true }) }, '$."image"', 'a', { decorative: true })).toBe('same');
  });
  it('is gone when it was marked as decoration since', () => {
    expect(answerUse({ image: use('a', { alt: '', decorative: true }) }, '$."image"', 'a', { alt: 'x' })).toBe('gone');
  });
});

describe('withoutAlts', () => {
  it("is the same for two documents that differ in their images' texts alone", () => {
    const answered = answerUse(answerUse(doc(), '$."image"', 'a', { decorative: true }) as object as Record<string, unknown>, '$."body"."content"[1]."attrs"."asset"', 'a', { alt: 'Ofn' });
    expect(withoutAlts(answered as Record<string, unknown>)).toEqual(withoutAlts(doc()));
  });
  it('is not for a caption, another file, or a field that is called alt', () => {
    const base = withoutAlts(doc());
    expect(withoutAlts({ ...doc(), alt: 'annað' })).not.toEqual(base);
    expect(withoutAlts({ ...doc(), image: use('b') })).not.toEqual(base);
    const captioned = doc();
    captioned.body.content[1]!.attrs!.caption = 'Annar';
    expect(withoutAlts(captioned)).not.toEqual(base);
  });
});

describe('withFile', () => {
  it('puts the file in every place of the other, with all that was beside it', () => {
    const { data, places } = withFile(doc(), 'a', 'c');
    expect(places).toBe(3);
    expect(data).toEqual(JSON.parse(JSON.stringify(doc()).replaceAll('"_ref":"a"', '"_ref":"c"')));
  });
  it('changes nothing where the file is not, and no reference to an entry', () => {
    const entry = { of: { _ref: 'a', _kind: 'entry' } };
    expect(withFile(entry, 'a', 'c')).toEqual({ data: entry, places: 0 });
  });
});
