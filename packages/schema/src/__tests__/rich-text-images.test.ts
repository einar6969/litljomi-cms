import { describe, expect, it } from 'vitest';
import { defineModule, defineType, extendType, image, moduleSnapshot, richText, text, type AnyFieldKind, type RichTextField } from '../index.ts';

// The rich-text field's `images` option (LABAK stage 3, E5 option a): it lets the editor insert
// images from the library. It governs the editor's control only, so it is absent unless set, the
// stored format is the same with it or without it, and the schema snapshot does not record it.

const A = '00000000-0000-4000-8000-0000000000a1';
const withImage = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Texti' }] },
    { type: 'image', attrs: { asset: { _ref: A, _kind: 'asset' }, alt: 'Brauð' } },
  ],
};

const moduleOf = (body: AnyFieldKind) =>
  defineModule({
    tenant: 'fixture',
    locale: 'is',
    branding: { name: 'Fixture' },
    types: [defineType({ name: 'article', version: 1, label: 'Article', fields: { title: text({ label: 'Title' }), body }, preview: { title: 'title' }, orderBy: 'title' })],
    structure: [],
    site: {},
  });

describe('richText images option', () => {
  it('is off by default and then absent from the field, which has exactly the keys it had before', () => {
    const field = richText({ label: 'R' });
    expect('images' in field).toBe(false);
    expect(Object.keys(field).sort()).toEqual(['draftSchema', 'kind', 'label', 'project', 'publishSchema', 'required', 'tsType', 'withOptions']);
    expect('images' in richText({ label: 'R', images: false })).toBe(false);
  });

  it('is on when set', () => {
    expect(richText({ label: 'R', images: true }).images).toBe(true);
  });

  it('does not change the stored format: image nodes are valid with the option and without it', () => {
    for (const field of [richText({ label: 'R' }), richText({ label: 'R', images: true })]) {
      expect(field.draftSchema().safeParse(withImage).success).toBe(true);
      expect(field.publishSchema().safeParse(withImage).success).toBe(true);
      expect(field.tsType()).toBe('ProjectedRichTextDoc | null');
    }
  });

  it('is kept and set through withOptions', () => {
    expect((richText({ label: 'R', images: true }).withOptions({ label: 'Meginmál' }) as RichTextField).images).toBe(true);
    expect((richText({ label: 'R' }).withOptions({ images: true }) as RichTextField).images).toBe(true);
    expect('images' in richText({ label: 'R', images: true }).withOptions({ images: false })).toBe(false);
  });

  it('is set on a library field through extendType, and refused on a field of another kind', () => {
    const base = defineType({
      name: 'news',
      version: 1,
      label: 'News',
      fields: { title: text({ label: 'Title' }), body: richText({ label: 'Body' }), pic: image({ label: 'Pic' }) },
      preview: { title: 'title' },
      orderBy: 'title',
    });
    const ext = extendType(base, { fieldOverrides: { body: { label: 'Meginmál', images: true } } });
    expect((ext.fields.body as { images?: boolean }).images).toBe(true);
    expect(ext.fields.body?.label).toBe('Meginmál');
    expect('images' in base.fields.body).toBe(false);
    expect(() => extendType(base, { fieldOverrides: { title: { images: true } } })).toThrow(/images/);
    expect(() => extendType(base, { fieldOverrides: { pic: { images: true } } })).toThrow(/images/);
  });

  it('leaves the schema snapshot unchanged', () => {
    expect(moduleSnapshot(moduleOf(richText({ label: 'B', images: true })))).toEqual(moduleSnapshot(moduleOf(richText({ label: 'B' }))));
  });
});
