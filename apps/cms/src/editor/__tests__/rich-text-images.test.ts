// @vitest-environment jsdom
import { richTextDocSchema } from '@litljomi/rich-text';
import { richTextExtensions } from '@litljomi/rich-text/editor';
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';
import { altOnReplace, insertImage, removeImage, replaceImage, selectedImage, setImageAlt } from '../form/rich-text-images';

// The document changes of the rich-text image control (LABAK stage 3), on a real Tiptap editor with
// the v1 configuration.

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const img = (ref: string, alt: string, caption?: string) => ({
  type: 'image',
  attrs: { asset: { _ref: ref, _kind: 'asset' }, alt, ...(caption === undefined ? {} : { caption }) },
});

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});
const make = (content: unknown) => {
  editor = new Editor({ extensions: richTextExtensions(), content: content as Record<string, unknown> });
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
    expect(selectedImage(e)).toEqual({ pos: 8, ref: A, alt: 'Rúgbrauð' });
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
    expect(selectedImage(e)).toEqual({ pos: 4, ref: B, alt: 'Önnur' });
  });

  it('finds the new image when the same file is already in the text', () => {
    const e = make({ type: 'doc', content: [img(A, 'x'), para('a b')] });
    e.commands.setTextSelection(3); // inside "a b", after the image
    insertImage(e, { id: A, defaultAlt: 'y' });
    expect(saved(e).content).toEqual([img(A, 'x'), para('a'), img(A, 'y'), para(' b')]);
    expect(selectedImage(e)).toEqual({ pos: 4, ref: A, alt: 'y' });
  });

  it('inserts into an empty field', () => {
    const e = make(undefined);
    insertImage(e, { id: A, defaultAlt: 'Brauð' });
    expect(saved(e).content).toContainEqual(img(A, 'Brauð'));
    expect(e.isEmpty).toBe(false);
  });
});

describe('replaceImage, setImageAlt and removeImage', () => {
  it('replaces the file and the alt text, keeps the caption as stored, and keeps the image selected', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'Gamall', 'Myndatexti'), para('b')] });
    expect(replaceImage(e, 3, { id: B, defaultAlt: 'Ný' }, 'Ný')).toBe(true);
    expect(saved(e).content[1]).toEqual(img(B, 'Ný', 'Myndatexti'));
    expect(selectedImage(e)).toEqual({ pos: 3, ref: B, alt: 'Ný' });
  });

  it('sets the alt text of this use only, and the image stays selected', () => {
    const e = make({ type: 'doc', content: [para('a'), img(A, 'x', 'C'), img(A, 'y'), para('b')] });
    e.commands.setNodeSelection(3);
    expect(setImageAlt(e, 3, 'Brauð á borði')).toBe(true);
    expect(saved(e).content.slice(1)).toEqual([img(A, 'Brauð á borði', 'C'), img(A, 'y'), para('b')]);
    expect(selectedImage(e)).toEqual({ pos: 3, ref: A, alt: 'Brauð á borði' });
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
    expect(replaceImage(e, 0, { id: B, defaultAlt: null }, '')).toBe(false);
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
