// @vitest-environment jsdom
import { richTextDocSchema } from '@litljomi/rich-text';
import { richTextExtensions } from '@litljomi/rich-text/editor';
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';
import { altOnReplace, captionOnReplace, insertImage, removeImage, replaceImage, selectedImage, setImageAlt, setImageCaption } from '../form/rich-text-images';

// The document changes of the rich-text image control (LABAK stage 3), on a real Tiptap editor with
// the v1 configuration.

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const img = (ref: string, alt: string, caption?: string) => ({
  type: 'image',
  attrs: { asset: { _ref: ref, _kind: 'asset' }, alt, ...(caption === undefined ? {} : { caption }) },
});

// Every editor a test makes is destroyed after it: one left behind flushes its DOM observer on a timer,
// after the test's document is gone.
const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy();
});
const make = (content: unknown) => {
  const editor = new Editor({ extensions: richTextExtensions(), content: content as Record<string, unknown> });
  editors.push(editor);
  return editor;
};
/** The document as the field saves it. */
const saved = (e: Editor) => {
  const parsed = richTextDocSchema.safeParse(e.getJSON());
  expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  return parsed.data!;
};

describe('insertImage', () => {
  it('splits the paragraph at the cursor, inserts the file with its default alt text and selects it', () => {
    const e = make({ type: 'doc', content: [para('Fyrir eftir')] });
    e.commands.setTextSelection(7); // after "Fyrir " (the paragraph opens at 0)
    expect(insertImage(e, { id: A, defaultAlt: 'Rúgbrauð' })).toBe(true);
    expect(saved(e).content).toEqual([para('Fyrir '), img(A, 'Rúgbrauð'), para('eftir')]);
    expect(selectedImage(e)).toEqual({ pos: 8, ref: A, alt: 'Rúgbrauð', caption: '' });
  });

  it('gives a file without a default alt text an empty one', () => {
    const e = make({ type: 'doc', content: [para('Texti')] });
    e.commands.setTextSelection(6);
    insertImage(e, { id: A, defaultAlt: null });
    expect(saved(e).content).toContainEqual(img(A, ''));
  });

  it('puts the new image after a selected one, not in its place, and selects the new one', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'Fyrsta'), para('b')] });
    e.commands.setNodeSelection(3);
    expect(selectedImage(e)?.ref).toBe(A);
    insertImage(e, { id: B, defaultAlt: 'Önnur' });
    expect(saved(e).content).toEqual([para('a'), img(A, 'Fyrsta'), img(B, 'Önnur'), para('b')]);
    expect(selectedImage(e)).toEqual({ pos: 4, ref: B, alt: 'Önnur', caption: '' });
  });

  it('finds the new image when the same file is already in the text', () => {
    const e = make({ type: 'doc', content: [img(A, 'x'), para('a b')] });
    e.commands.setTextSelection(3); // inside "a b", after the image
    insertImage(e, { id: A, defaultAlt: 'y' });
    expect(saved(e).content).toEqual([img(A, 'x'), para('a'), img(A, 'y'), para(' b')]);
    expect(selectedImage(e)).toEqual({ pos: 4, ref: A, alt: 'y', caption: '' });
  });

  it('inserts into an empty field', () => {
    const e = make(undefined);
    insertImage(e, { id: A, defaultAlt: 'Brauð' });
    expect(saved(e).content).toContainEqual(img(A, 'Brauð'));
    expect(e.isEmpty).toBe(false);
  });
});

describe('replaceImage, setImageAlt and removeImage', () => {
  it('replaces the file, the alt text and the caption with those given, and keeps the image selected', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'Gamall', 'Gamall texti'), para('b')] });
    expect(replaceImage(e, 3, { id: B, defaultAlt: 'Ný' }, 'Ný', 'Myndatexti')).toBe(true);
    expect(saved(e).content[1]).toEqual(img(B, 'Ný', 'Myndatexti'));
    expect(selectedImage(e)).toEqual({ pos: 3, ref: B, alt: 'Ný', caption: 'Myndatexti' });
  });

  it('sets the alt text of this use only, and the image stays selected', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x', 'C'), img(A, 'y'), para('b')] });
    e.commands.setNodeSelection(3);
    expect(setImageAlt(e, 3, 'Brauð á borði')).toBe(true);
    expect(saved(e).content.slice(1)).toEqual([img(A, 'Brauð á borði', 'C'), img(A, 'y'), para('b')]);
    expect(selectedImage(e)).toEqual({ pos: 3, ref: A, alt: 'Brauð á borði', caption: 'C' });
  });

  it('removes the image and nothing else', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x'), para('b')] });
    expect(removeImage(e, 3)).toBe(true);
    expect(saved(e).content).toEqual([para('a'), para('b')]);
    expect(selectedImage(e)).toBeNull();
  });

  it('refuses a position that holds no image', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x'), para('b')] });
    const before = e.getJSON();
    expect(replaceImage(e, 0, { id: B, defaultAlt: null }, '', '')).toBe(false);
    expect(setImageAlt(e, 0, 'z')).toBe(false);
    expect(removeImage(e, 0)).toBe(false);
    expect(e.getJSON()).toEqual(before);
  });

  it('selectedImage is null for a text selection', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x')] });
    e.commands.setTextSelection(1);
    expect(selectedImage(e)).toBeNull();
  });
});

// MD-06: the caption the format already carries, set for one use of an image.
describe('captions', () => {
  it('sets the caption of this use only, and the image stays selected with its alt text', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x'), img(A, 'y', 'Önnur'), para('b')] });
    e.commands.setNodeSelection(3);
    expect(setImageCaption(e, 3, 'Brauð úr ofninum')).toBe(true);
    expect(saved(e).content.slice(1)).toEqual([img(A, 'x', 'Brauð úr ofninum'), img(A, 'y', 'Önnur'), para('b')]);
    expect(selectedImage(e)).toEqual({ pos: 3, ref: A, alt: 'x', caption: 'Brauð úr ofninum' });
  });

  it('changes a caption, and keeps the spaces typed inside and after it', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x', 'Gamall'), para('b')] });
    setImageCaption(e, 3, 'Nýr texti ');
    expect(saved(e).content[1]).toEqual(img(A, 'x', 'Nýr texti '));
  });

  it.each(['', '   '])('takes the caption away when it is emptied (%j): the stored image has none', (typed) => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x', 'Myndatexti'), para('b')] });
    e.commands.setNodeSelection(3);
    expect(setImageCaption(e, 3, typed)).toBe(true);
    expect(saved(e).content[1]).toEqual(img(A, 'x'));
    expect(JSON.stringify(saved(e))).not.toContain('caption');
    expect(selectedImage(e)).toEqual({ pos: 3, ref: A, alt: 'x', caption: '' });
  });

  it('refuses a position that holds no image', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x'), para('b')] });
    const before = e.getJSON();
    expect(setImageCaption(e, 0, 'z')).toBe(false);
    expect(e.getJSON()).toEqual(before);
  });

  it("an inserted image starts from the file's own caption, and has none where the file has none", () => {
    const e = make({ type: 'doc', content: [para('Texti')] });
    e.commands.setTextSelection(6);
    insertImage(e, { id: A, defaultAlt: 'Rúgbrauð', caption: 'Bakað í morgun' });
    expect(saved(e).content).toContainEqual(img(A, 'Rúgbrauð', 'Bakað í morgun'));
    expect(selectedImage(e)?.caption).toBe('Bakað í morgun');
    for (const none of [null, undefined, '', '  ']) {
      const plain = make({ type: 'doc', content: [para('Texti')] });
      insertImage(plain, { id: B, defaultAlt: null, caption: none });
      expect(JSON.stringify(saved(plain))).not.toContain('caption');
      plain.destroy();
    }
  });

  it('a replaced image has the caption it is given, and none when that is empty', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x', 'Gamall'), img(A, 'y', 'Gamall'), para('b')] });
    replaceImage(e, 3, { id: B, defaultAlt: null }, 'x', 'Nýr');
    replaceImage(e, 4, { id: B, defaultAlt: null }, 'y', ' ');
    expect(saved(e).content.slice(1, 3)).toEqual([img(B, 'x', 'Nýr'), img(B, 'y')]);
  });
});

// A caption follows the picture as the alt text does: picture B is never left under a caption that
// came from file A (a name, a credit), which the editor never wrote for it.
describe('captionOnReplace', () => {
  const next = { id: B, defaultAlt: null, caption: 'Nýr myndatexti' };
  const bare = { id: B, defaultAlt: null };
  it("takes the new file's caption when this use's is the previous file's own, or empty", () => {
    expect(captionOnReplace('Jón Jónsson, formaður', 'Jón Jónsson, formaður', next)).toBe('Nýr myndatexti');
    expect(captionOnReplace('', 'Jón Jónsson, formaður', next)).toBe('Nýr myndatexti');
    expect(captionOnReplace('  ', null, next)).toBe('Nýr myndatexti');
  });
  it('has none when the new file has none: the previous file\'s caption does not stay under the new picture', () => {
    expect(captionOnReplace('Jón Jónsson, formaður', 'Jón Jónsson, formaður', bare)).toBe('');
    expect(captionOnReplace('Jón Jónsson, formaður', 'Jón Jónsson, formaður', { ...bare, caption: null })).toBe('');
    expect(captionOnReplace('', null, bare)).toBe('');
  });
  it('keeps a caption the editor wrote for this use', () => {
    expect(captionOnReplace('Mín orð', 'Jón Jónsson, formaður', next)).toBe('Mín orð');
    expect(captionOnReplace('Mín orð', null, next)).toBe('Mín orð');
    expect(captionOnReplace('Mín orð', null, bare)).toBe('Mín orð');
  });
  it("keeps a caption when the previous file's own is not known", () => {
    expect(captionOnReplace('Gamall texti', undefined, next)).toBe('Gamall texti');
  });
});

describe('altOnReplace', () => {
  const next = { id: B, defaultAlt: 'Nýr texti' };
  it("takes the new file's default when the alt text is the previous file's default or empty", () => {
    expect(altOnReplace('Gamall texti', 'Gamall texti', next)).toBe('Nýr texti');
    expect(altOnReplace('', 'Gamall texti', next)).toBe('Nýr texti');
    expect(altOnReplace('  ', null, next)).toBe('Nýr texti');
    expect(altOnReplace('', null, { id: B, defaultAlt: null })).toBe('');
  });
  it('keeps an alt text the editor wrote for this use', () => {
    expect(altOnReplace('Minn texti', 'Gamall texti', next)).toBe('Minn texti');
    expect(altOnReplace('Minn texti', null, next)).toBe('Minn texti');
  });
  it("keeps a non-empty alt text when the previous file's default is not known", () => {
    expect(altOnReplace('Gamall texti', undefined, next)).toBe('Gamall texti');
  });
});

describe('an image marked as decoration (decision 116.3)', () => {
  const marked = { type: 'image', attrs: { ...img(A, '').attrs, decorative: true } };
  const attrsOf = (e: Editor) => (saved(e).content?.[0] as { attrs: Record<string, unknown> }).attrs;

  it('keeps its mark through the editor and a caption, and loses it with a text or another file', () => {
    const e = make({ type: 'doc', content: [marked, para('x')] });
    expect(attrsOf(e)).toMatchObject({ alt: '', decorative: true });
    setImageCaption(e, 0, 'Myndatexti');
    setImageAlt(e, 0, ' ');
    expect(attrsOf(e)).toMatchObject({ decorative: true });
    setImageAlt(e, 0, 'Brauð');
    expect(attrsOf(e).decorative).toBeUndefined();
    const other = make({ type: 'doc', content: [marked, para('x')] });
    replaceImage(other, 0, { id: B, defaultAlt: null }, '', '');
    expect(attrsOf(other)).toMatchObject({ asset: { _ref: B } });
    expect(attrsOf(other).decorative).toBeUndefined();
  });
});
