import { describe, expect, it } from 'vitest';
import { date, datetime, defineType, extendType, group, image, isManuallyOrdered, link, list, MANUAL_ORDER, number, previewMediaPath, select, text } from '../index.ts';

const t = defineType({
  name: 't',
  version: 1,
  label: 'T',
  fields: { title: text({ label: 'Titill', required: true, max: 5 }) },
  preview: { title: 'title' },
  orderBy: 'title',
});

describe('defineType', () => {
  it('draft validator accepts empty required fields; publish validator rejects them', () => {
    expect(t.draftValidator().safeParse({}).success).toBe(true);
    expect(t.publishValidator().safeParse({}).success).toBe(false);
    expect(t.publishValidator().safeParse({ title: 'abcdef' }).success).toBe(false);
    expect(t.publishValidator().safeParse({ title: 'abc' }).success).toBe(true);
  });

  // WR-03: a draft keeps a text over its publication limit, up to the wider bound of its own.
  it('still checks types on draft, and a bound of its own on length', () => {
    expect(t.draftValidator().safeParse({ title: 5 }).success).toBe(false);
    expect(t.draftValidator().safeParse({ title: 'abcdef' }).success).toBe(true);
    expect(t.draftValidator().safeParse({ title: 'a'.repeat(2001) }).success).toBe(false);
    expect(t.draftValidator().safeParse({ title: null }).success).toBe(true);
  });

  it('strips unknown keys on draft parse', () => {
    expect(t.draftValidator().parse({ title: 'a', junk: 1 })).toEqual({ title: 'a' });
  });

  it('maps title and sort_at columns', () => {
    const n = defineType({
      name: 'n',
      version: 1,
      label: 'N',
      fields: { title: text({ label: 'T' }), when: date({ label: 'D' }) },
      preview: { title: 'title' },
      orderBy: 'when',
    });
    expect(n.queryColumns({ title: 'Hæ', when: '2025-01-02' })).toEqual({ title: 'Hæ', sortAt: '2025-01-02', detail: null });
    expect(n.queryColumns({})).toEqual({ title: null, sortAt: null, detail: null });
    expect(n.queryColumns(null)).toEqual({ title: null, sortAt: null, detail: null });
  });

  it("cuts a title at the column's 500 characters, so a long heading is not refused on every save", () => {
    const n = defineType({ name: 'n', version: 1, label: 'N', fields: { title: text({ label: 'T' }) }, preview: { title: 'title' }, orderBy: 'title' });
    expect(n.queryColumns({ title: 'a'.repeat(500) }).title).toBe('a'.repeat(500));
    expect(n.queryColumns({ title: 'a'.repeat(501) }).title).toBe('a'.repeat(500));
    // Characters as the database counts them: an emoji is one, and is never split.
    expect(n.queryColumns({ title: '😀'.repeat(501) }).title).toBe('😀'.repeat(500));
  });

  it('promotes sort_at (a timestamp column) only from a date or datetime field: a type ordered by a text field saves none', () => {
    const byTitle = defineType({ name: 'n', version: 1, label: 'N', fields: { title: text({ label: 'T' }) }, preview: { title: 'title' }, orderBy: 'title' });
    expect(byTitle.queryColumns({ title: 'Lokað á morgun' })).toEqual({ title: 'Lokað á morgun', sortAt: null, detail: null });
    const byDateTime = defineType({ name: 'n', version: 1, label: 'N', fields: { title: text({ label: 'T' }), at: datetime({ label: 'D' }) }, preview: { title: 'title' }, orderBy: 'at' });
    expect(byDateTime.queryColumns({ at: '2025-01-02T10:00:00Z' }).sortAt).toBe('2025-01-02T10:00:00Z');
  });
});

// A12: a type whose entries editors put in order (spec §5.1). The order is not in the document, so
// sort_at stays null and nothing else about the type changes.
describe("defineType with orderBy: 'manual'", () => {
  const manual = defineType({
    name: 'partner',
    version: 1,
    label: 'Partner',
    fields: { title: text({ label: 'T' }), since: date({ label: 'D' }) },
    preview: { title: 'title' },
    orderBy: 'manual',
  });

  it('is manually ordered; a type ordered by a field is not', () => {
    expect(manual.orderBy).toBe(MANUAL_ORDER);
    expect(isManuallyOrdered(manual)).toBe(true);
    expect(isManuallyOrdered(t)).toBe(false);
  });

  it('promotes the title and no sort_at, even with a date field in the document', () => {
    expect(manual.queryColumns({ title: 'Samstarf', since: '2025-01-02' })).toEqual({ title: 'Samstarf', sortAt: null, detail: null });
  });

  it('keeps its validators: the order is not a field', () => {
    expect(manual.draftValidator().parse({ title: 'a', manual: 1 })).toEqual({ title: 'a' });
    expect(manual.publishValidator().safeParse({ title: 'a' }).success).toBe(true);
  });

  it("refuses a field named 'manual' when the type is ordered manually, so orderBy can mean only one thing", () => {
    expect(() =>
      defineType({ name: 'x', version: 1, label: 'X', fields: { title: text({ label: 'T' }), manual: text({ label: 'M' }) }, preview: { title: 'title' }, orderBy: 'manual' }),
    ).toThrow(/manual/);
    // A field called manual is still fine on a type ordered by another field.
    expect(() =>
      defineType({ name: 'x', version: 1, label: 'X', fields: { title: text({ label: 'T' }), manual: text({ label: 'M' }) }, preview: { title: 'title' }, orderBy: 'title' }),
    ).not.toThrow();
  });

  it('extendType keeps the manual order', () => {
    const extended = extendType(manual, { label: 'Samstarfsaðili' });
    expect(isManuallyOrdered(extended)).toBe(true);
    expect(() => extendType(manual, { extraFields: { manual: text({ label: 'M' }) } })).toThrow(/manual/);
  });
});

describe('extendType', () => {
  it('overrides labels and adds fields without changing the base', () => {
    const ext = extendType(t, {
      label: 'T2',
      fieldOverrides: { title: { label: 'Fyrirsögn', required: false } },
      extraFields: { note: text({ label: 'Athugasemd', multiline: true }) },
    });
    expect(ext.label).toBe('T2');
    expect(ext.fields.title?.label).toBe('Fyrirsögn');
    expect(Object.keys(ext.fields)).toEqual(['title', 'note']);
    expect(ext.publishValidator().safeParse({}).success).toBe(true);
    expect(ext.publishValidator().safeParse({ title: 'abcdef' }).success).toBe(false);

    expect(t.label).toBe('T');
    expect(t.fields.title.label).toBe('Titill');
    expect(Object.keys(t.fields)).toEqual(['title']);
    expect(t.publishValidator().safeParse({}).success).toBe(false);
  });

  it('rejects unknown overrides and duplicate extra fields', () => {
    expect(() => extendType(t, { fieldOverrides: { nope: { label: 'x' } } })).toThrow();
    expect(() => extendType(t, { extraFields: { title: link({ label: 'x' }) } })).toThrow();
  });
});

describe('type metadata', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const withMedia = defineType({
    name: 'm',
    version: 3,
    label: 'M',
    fields: { title: text({ label: 'T' }), pic: image({ label: 'I' }), when: date({ label: 'D' }) },
    preview: { title: 'title', media: 'pic' },
    orderBy: 'when',
    transforms: { 2: (d) => ({ ...(d as object), upgraded: true }) },
  });

  it('keeps preview.media', () => {
    expect(withMedia.preview).toEqual({ title: 'title', media: 'pic' });
    expect(withMedia.draftValidator().safeParse({ pic: { _ref: A, _kind: 'asset', alt: '' } }).success).toBe(true);
  });

  it('extendType keeps name, version, preview, orderBy and transforms', () => {
    const ext = extendType(withMedia, { label: 'M2', fieldOverrides: { pic: { label: 'Mynd' } } });
    expect(ext.name).toBe('m');
    expect(ext.version).toBe(3);
    expect(ext.preview).toEqual({ title: 'title', media: 'pic' });
    expect(ext.orderBy).toBe('when');
    expect(ext.transforms).toBe(withMedia.transforms);
    expect(ext.transforms?.[2]?.({})).toEqual({ upgraded: true });
  });

  it('draft date rejects the empty string (empty is stored as null)', () => {
    expect(withMedia.draftValidator().safeParse({ when: '' }).success).toBe(false);
    expect(withMedia.draftValidator().safeParse({ when: null }).success).toBe(true);
  });
});

describe('defineType field keys', () => {
  const build = (fields: Record<string, ReturnType<typeof text>>) =>
    defineType({ name: 'k', version: 1, label: 'K', fields, preview: { title: 'title' }, orderBy: 'title' });
  const ok = { title: text({ label: 'T' }) };

  it.each(['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'])('rejects the reserved key %s', (key) => {
    expect(() => build(Object.defineProperty({ ...ok }, key, { value: text({ label: 'X' }), enumerable: true }))).toThrow(/field key/);
  });
  it.each(['', '1a', 'a b', 'a-b', 'a.b', '_a', 'a$', 'é', 'a\n'])('rejects the non-identifier key %j', (key) => {
    expect(() => build({ ...ok, [key]: text({ label: 'X' }) })).toThrow(/field key/);
  });
  it('caps keys at 64 characters, as the database does (decision 29)', () => {
    expect(() => build({ ...ok, ['a'.repeat(64)]: text({ label: 'X' }) })).not.toThrow();
    expect(() => build({ ...ok, ['a'.repeat(65)]: text({ label: 'X' }) })).toThrow(/field key/);
  });
  it.each(['title', 'secondaryImage', 'a1', 'snake_case', 'A'])('accepts the key %s', (key) => {
    expect(() => build({ ...ok, [key]: text({ label: 'X' }) })).not.toThrow();
  });
  describe('the names the search in entries\' text leaves out (decision 113.4)', () => {
    const plain = {
      text: text({ label: 'X' }),
      select: select({ label: 'X', options: [{ value: 'a', label: 'A' }] }),
      date: date({ label: 'X' }),
      datetime: datetime({ label: 'X' }),
    };
    const cases = Object.keys(plain).flatMap((kind) => ['type', 'href', 'url'].map((key) => [kind, key] as const));

    it.each(cases)('refuses a %s field named %s, in a type and in a group', (kind, key) => {
      const field = plain[kind as keyof typeof plain];
      expect(() => defineType({ name: 'k', version: 1, label: 'K', fields: { ...ok, [key]: field }, preview: { title: 'title' }, orderBy: 'title' })).toThrow(`field "${key}"`);
      expect(() => group({ label: 'G', fields: { [key]: field } })).toThrow(`field "${key}"`);
    });
    it('accepts them for a kind that stores no plain string', () => {
      expect(() => defineType({ name: 'k', version: 1, label: 'K', fields: { ...ok, url: link({ label: 'X' }), type: number({ label: 'X' }), href: list(text({ label: 'X' }), { label: 'X' }) }, preview: { title: 'title' }, orderBy: 'title' })).not.toThrow();
    });
  });
  it('rejects a fields object whose prototype is set, such as a literal __proto__ key', () => {
    const inherited = { extra: text({ label: 'X' }) };
    expect(() =>
      defineType({ name: 'p', version: 1, label: 'P', fields: { __proto__: inherited as never, title: text({ label: 'T' }) }, preview: { title: 'title' }, orderBy: 'title' }),
    ).toThrow(/prototype/);
    expect(() =>
      defineType({ name: 'p', version: 1, label: 'P', fields: Object.create({ extra: text({ label: 'X' }) }), preview: { title: 'title' }, orderBy: 'title' } as never),
    ).toThrow(/prototype/);
  });
  it('accepts a null-prototype fields object', () => {
    const fields = Object.assign(Object.create(null), { title: text({ label: 'T' }) });
    expect(() => defineType({ name: 'p', version: 1, label: 'P', fields, preview: { title: 'title' }, orderBy: 'title' })).not.toThrow();
  });
});

describe('preview media (the list\'s thumbnail)', () => {
  const typeWith = (media?: string) =>
    defineType({
      name: 'm',
      version: 1,
      label: 'M',
      fields: { title: text({ label: 'T' }), portrait: image({ label: 'P' }), images: list(image({ label: 'I' }), { label: 'Is' }), names: list(text({ label: 'N' }), { label: 'Ns' }) },
      preview: { title: 'title', ...(media ? { media } : {}) },
      orderBy: 'title',
    } as never);

  // The paths are cms.draft_refs.path's (121_draft_asset_refs asserts the same strings in the database).
  it('is an image field\'s path, or the first item\'s of a list of images', () => {
    expect(previewMediaPath(typeWith('portrait'))).toBe('$."portrait"');
    expect(previewMediaPath(typeWith('images'))).toBe('$."images"[0]."value"');
    expect(previewMediaPath(typeWith())).toBeNull();
  });

  it('refuses a field that holds no image', () => {
    expect(() => typeWith('title')).toThrow(/preview media "title" is not an image field or a list of images/);
    expect(() => typeWith('names')).toThrow(/preview media "names"/);
  });
});

describe('preview detail (the list\'s contextual column)', () => {
  const options = [{ value: 'a', label: 'Almenningsrými' }, { value: 'l', label: 'Leiksvæði' }];
  const typeWith = (detail?: string) =>
    defineType({
      name: 'd',
      version: 1,
      label: 'D',
      fields: { title: text({ label: 'T' }), job: text({ label: 'J' }), kind: select({ label: 'K', options }), cats: list(select({ label: 'C', options }), { label: 'Cs' }), when: date({ label: 'W' }) },
      preview: { title: 'title', ...(detail ? { detail } : {}) },
      orderBy: 'title',
    } as never);

  it('is a text field\'s value, a select\'s label, or a list of selects\' labels', () => {
    expect(typeWith('job').queryColumns({ title: 'x', job: '  Landslagsarkitekt ' }).detail).toBe('Landslagsarkitekt');
    expect(typeWith('kind').queryColumns({ kind: 'l' }).detail).toBe('Leiksvæði');
    expect(typeWith('cats').queryColumns({ cats: [{ _key: 'k1', value: 'a' }, { _key: 'k2', value: 'l' }] }).detail).toBe('Almenningsrými, Leiksvæði');
  });

  it('is null for nothing, an unknown value, or a type without one; unknown items are left out', () => {
    expect(typeWith('job').queryColumns({ job: '   ' }).detail).toBeNull();
    expect(typeWith('kind').queryColumns({ kind: 'nope' }).detail).toBeNull();
    expect(typeWith('cats').queryColumns({ cats: [] }).detail).toBeNull();
    expect(typeWith('cats').queryColumns({ cats: [{ _key: 'k', value: 'nope' }, { _key: 'm', value: 'a' }] }).detail).toBe('Almenningsrými');
    expect(typeWith().queryColumns({ job: 'x' }).detail).toBeNull();
  });

  it('is cut to 300 characters, the column\'s limit', () => {
    expect(typeWith('job').queryColumns({ job: 'x'.repeat(400) }).detail).toHaveLength(300);
    // Code points, as the database's char_length counts them: no emoji is split in two.
    const cut = typeWith('job').queryColumns({ job: '😀'.repeat(400) }).detail!;
    expect(Array.from(cut)).toHaveLength(300);
    expect(cut).toBe('😀'.repeat(300));
  });

  it('refuses a field that cannot give one', () => {
    expect(() => typeWith('when')).toThrow(/preview detail "when" is not a text field, a select or a list of selects/);
  });
});

describe('sections', () => {
  const fields = { title: text({ label: 'T' }), lead: text({ label: 'L' }), when: date({ label: 'D' }) };
  const base = { name: 's', version: 1, label: 'S', fields, preview: { title: 'title' as const }, orderBy: 'when' as const };

  it('are optional, and kept as given', () => {
    expect(defineType(base).sections).toBeUndefined();
    const sections = [{ label: 'Grunn', fields: ['lead', 'when'] as const }];
    expect(defineType({ ...base, sections }).sections).toEqual(sections);
  });

  it('refuse a key that is not a field, a key in two sections and an empty label', () => {
    expect(() => defineType({ ...base, sections: [{ label: 'A', fields: ['nope' as 'lead'] }] })).toThrow(/not a field/);
    expect(() => defineType({ ...base, sections: [{ label: 'A', fields: ['lead'] }, { label: 'B', fields: ['lead'] }] })).toThrow(/two sections/);
    expect(() => defineType({ ...base, sections: [{ label: ' ', fields: ['lead'] }] })).toThrow(/without a label/);
  });

  it('can have a line of help and two columns, and refuse an empty help and any other number', () => {
    const sections = [{ label: 'A', fields: ['lead', 'when'] as const, help: 'Í fæti vefsins.', columns: 2 as const }];
    expect(defineType({ ...base, sections }).sections).toEqual(sections);
    expect(() => defineType({ ...base, sections: [{ label: 'A', fields: ['lead'], help: ' ' }] })).toThrow(/empty help/);
    expect(() => defineType({ ...base, sections: [{ label: 'A', fields: ['lead'], columns: 3 as 2 }] })).toThrow(/only have 2 columns/);
  });

  it('change neither validation nor the query columns', () => {
    const plain = defineType(base);
    const sectioned = defineType({ ...base, sections: [{ label: 'A', fields: ['lead'] }] });
    const data = { title: 'x', lead: 'y', when: '2026-01-01' };
    expect(sectioned.publishValidator().parse(data)).toEqual(plain.publishValidator().parse(data));
    expect(sectioned.queryColumns(data)).toEqual(plain.queryColumns(data));
  });

  it('extendType keeps the base sections, takes new ones, and checks them against the extended fields', () => {
    const t = defineType({ ...base, sections: [{ label: 'A', fields: ['lead'] }] });
    expect(extendType(t, {}).sections).toEqual([{ label: 'A', fields: ['lead'] }]);
    const ext = extendType(t, { extraFields: { more: text({ label: 'M' }) }, sections: [{ label: 'B', fields: ['more', 'lead'] }] });
    expect(ext.sections).toEqual([{ label: 'B', fields: ['more', 'lead'] }]);
    expect(() => extendType(t, { sections: [{ label: 'B', fields: ['more'] }] })).toThrow(/not a field/);
  });
});
