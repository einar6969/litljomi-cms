import { describe, expect, it } from 'vitest';
import { compareSchema, defineType, extendType, group, image, list, misplacedSvgs, moduleSnapshot, resolveAsset, richText, supportsSvg, text, video, type ModuleManifest, type ProjectionContext } from '../index.ts';

// The image field's `svg` option (decision 122.7): enforced wherever content is delivered, and the module's capability.
const SVG = '33333333-3333-4333-8333-333333333333';
const PNG = '44444444-4444-4444-8444-444444444444';
const ctx: ProjectionContext = {
  asset: (id) => ({ id, url: `https://x.supabase.co/m/${id}`, width: 120, height: 40, mime: id === SVG ? 'image/svg+xml' : 'image/png', alt: '', focal: null, caption: null, credit: null }),
  entry: () => null,
};
const use = (id: string) => ({ _ref: id, _kind: 'asset' as const, alt: 'Merki' });
const type = (fields: Record<string, unknown>) => defineType({ name: 'a', version: 1, label: 'A', fields: { title: text({ label: 'T' }), ...(fields as Record<string, ReturnType<typeof text>>) }, preview: { title: 'title' }, orderBy: 'title' });
const mark = image({ label: 'Mark', svg: true });
const photo = image({ label: 'Photo' });

describe('the image field’s svg option', () => {
  it('is absent unless on, and survives an override', () => {
    expect('svg' in photo).toBe(false);
    expect('svg' in image({ label: 'I', svg: false })).toBe(false);
    expect(mark.svg).toBe(true);
    expect((mark.withOptions({ label: 'Other' }) as typeof mark).svg).toBe(true);
  });

  it('delivers an SVG only with the option, in the shape every image has', () => {
    expect(photo.project(use(SVG), ctx)).toBeNull();
    expect(resolveAsset(ctx, SVG)).toBeNull();
    const delivered = mark.project(use(SVG), ctx)!;
    expect(delivered).toMatchObject({ mime: 'image/svg+xml', width: 120, height: 40, alt: 'Merki' });
    expect(Object.keys(delivered)).toEqual(Object.keys(photo.project(use(PNG), ctx)!));
    expect(mark.project(use(PNG), ctx)).toEqual(photo.project(use(PNG), ctx));
  });

  it('a text and a video’s still deliver none, whatever the module’s other fields take', () => {
    const doc = { type: 'doc', content: [{ type: 'image', attrs: { asset: { _ref: SVG, _kind: 'asset' }, alt: 'x' } }] };
    expect(JSON.stringify(richText({ label: 'R', images: true }).project(doc as never, ctx))).not.toContain(SVG);
    expect(JSON.stringify(video({ label: 'V' }).project({ url: 'https://vimeo.com/1', title: 'x', still: use(SVG) } as never, ctx))).not.toContain(SVG);
  });

  it('a module takes SVGs when any image field has it, in a list or a group too', () => {
    expect(supportsSvg({ types: [type({ photo })] })).toBe(false);
    expect(supportsSvg({ types: [type({ photo }), type({ mark })] })).toBe(true);
    expect(supportsSvg({ types: [type({ l: list(mark, { label: 'L' }) })] })).toBe(true);
    expect(supportsSvg({ types: [type({ g: group({ label: 'G', fields: { l: list(mark, { label: 'L' }) } }) })] })).toBe(true);
  });
});

describe('extendType', () => {
  it('turns it on for an image, and refuses it on any other field', () => {
    const base = type({ photo, body: richText({ label: 'B' }) });
    expect(extendType(base, { fieldOverrides: { photo: { svg: true } } }).fields.photo).toMatchObject({ kind: 'image', svg: true });
    for (const field of ['title', 'body']) expect(() => extendType(base, { fieldOverrides: { [field]: { svg: true } } })).toThrow(`field "${field}" is not an image, so it has no svg option`);
    expect(() => extendType(base, { fieldOverrides: { photo: { documents: true } } })).toThrow('is not rich text, so it has no documents option');
  });
});

describe('misplacedSvgs', () => {
  const t = type({ mark, photo, marks: list(mark, { label: 'L' }), photos: list(photo, { label: 'L' }), g: group({ label: 'G', fields: { mark, photo } }), body: richText({ label: 'B', images: true }) });
  const wrong = (data: unknown) => misplacedSvgs(t, data, (id) => id === SVG);
  const item = (id: string) => [{ _key: 'a', value: use(id) }];

  it('finds none where SVGs are taken, and no other picture anywhere', () => {
    expect(wrong({ mark: use(SVG), marks: item(SVG), g: { mark: use(SVG) }, photo: use(PNG), photos: item(PNG) })).toEqual([]);
    expect(wrong({ mark: null, marks: null, g: null, title: 'x' })).toEqual([]);
    expect(wrong(null)).toEqual([]);
  });

  it.each([
    ['a field without the option', { photo: use(SVG) }],
    ['a list without it', { photos: item(SVG) }],
    ['a group’s field without it', { g: { photo: use(SVG) } }],
    ['a text', { body: { type: 'doc', content: [{ type: 'image', attrs: { asset: { _ref: SVG, _kind: 'asset' }, alt: '' } }] } }],
    ['a link in a text', { body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type: 'link', attrs: { asset: { _ref: SVG, _kind: 'asset' } } }] }] }] } }],
    ['a key the type doesn’t know', { old: use(SVG) }],
    ['a key beside a list’s value', { marks: [{ _key: 'a', other: use(SVG), value: use(PNG) }] }],
    ['inside a use that is allowed', { mark: { ...use(PNG), more: use(SVG) } }],
    ['a list where one image belongs', { mark: [use(SVG)] }],
    ['one image where a list belongs', { marks: use(SVG) }],
    ['a name every object has', { constructor: use(SVG) }],
  ])('finds one in %s', (_, data) => expect(wrong(data)).toEqual([SVG]));
});

describe('the schema snapshot', () => {
  const module = (field: unknown) => ({ tenant: 'acme', types: [type({ logo: field })] }) as unknown as ModuleManifest;

  it('names the option only where it is on, so every other module’s snapshot is as it was', () => {
    expect(moduleSnapshot(module(photo)).types.a!.fields.logo).toEqual({ kind: 'image', required: false });
    expect(moduleSnapshot(module(mark)).types.a!.fields.logo).toEqual({ kind: 'image', required: false, svg: true });
  });

  it('turning it on is allowed; turning it off would refuse published content, so it is breaking', () => {
    expect(compareSchema(moduleSnapshot(module(photo)), module(mark))).toEqual({ errors: [], changes: ['a.logo: now takes SVG files'] });
    expect(compareSchema(moduleSnapshot(module(mark)), module(photo)).errors.join()).toContain('logo: no longer takes SVG files');
  });
});
