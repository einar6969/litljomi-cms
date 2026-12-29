// Phase V, increment 3 (F1, WR-03, WR-04, WR-06, MD-13, SI-07): what guides the editor is data on
// the field, the same for every kind, and none of it is in the content, the snapshot or the delivery.
import { describe, expect, it } from 'vitest';
import {
  boolean,
  date,
  datetime,
  defineModule,
  defineType,
  draftLimit,
  extendType,
  generateDeliveryTypes,
  group,
  image,
  link,
  list,
  moduleSnapshot,
  compareSchema,
  number,
  reference,
  richText,
  select,
  text,
  video,
  type AnyFieldKind,
  type ImageField,
  type TextField,
} from '../index.ts';

const OPTIONS = [
  { value: 'event', label: 'Viðburður' },
  { value: 'news', label: 'Frétt' },
];

/** One field of every kind, built with the given display options. */
const everyKind = (o: { help?: string; helpWhen?: { field: string; equals: string | number | boolean; help: string }[]; confirmOnCopy?: boolean }): Record<string, AnyFieldKind> => ({
  text: text({ label: 'L', ...o }),
  number: number({ label: 'L', ...o }),
  boolean: boolean({ label: 'L', ...o }),
  date: date({ label: 'L', ...o }),
  datetime: datetime({ label: 'L', ...o }),
  select: select({ label: 'L', options: OPTIONS, ...o }),
  link: link({ label: 'L', ...o }),
  image: image({ label: 'L', ...o }),
  video: video({ label: 'L', ...o }),
  richText: richText({ label: 'L', ...o }),
  reference: reference({ label: 'L', to: ['news'], ...o }),
  group: group({ label: 'L', fields: { a: text({ label: 'A' }) }, ...o }),
  list: list(text({ label: 'A' }), { label: 'L', ...o }),
});

describe('display options on every field kind', () => {
  it('every factory carries help and helpWhen, and withOptions keeps and replaces them', () => {
    const helpWhen = [{ field: 'kind', equals: 'event', help: 'Bættu við lokatíma.' }];
    for (const [kind, field] of Object.entries(everyKind({ help: 'Hjálp', helpWhen }))) {
      expect(field.kind, kind).toBe(kind);
      expect(field.help, kind).toBe('Hjálp');
      expect(field.helpWhen, kind).toEqual(helpWhen);
      expect(field.withOptions({ label: 'Annað' }).help, kind).toBe('Hjálp');
      expect(field.withOptions({ help: 'Ný hjálp' }).help, kind).toBe('Ný hjálp');
      expect(field.withOptions({ required: true }).helpWhen, kind).toEqual(helpWhen);
    }
  });

  it('every factory carries confirmOnCopy, yes and no, and refuses what is neither', () => {
    for (const mark of [true, false]) {
      for (const [kind, field] of Object.entries(everyKind({ confirmOnCopy: mark }))) {
        expect(field.confirmOnCopy, kind).toBe(mark);
        expect(field.withOptions({ label: 'Annað' }).confirmOnCopy, kind).toBe(mark);
        expect(field.withOptions({ confirmOnCopy: !mark }).confirmOnCopy, kind).toBe(!mark);
      }
    }
    expect(() => text({ label: 'L', confirmOnCopy: 'yes' as unknown as boolean })).toThrow(/true or false/);
  });

  it('a field without them is exactly what it was: no key at all', () => {
    for (const [kind, field] of Object.entries(everyKind({}))) {
      expect('help' in field, kind).toBe(false);
      expect('helpWhen' in field, kind).toBe(false);
      expect('confirmOnCopy' in field, kind).toBe(false);
    }
    expect('help' in text({ label: 'L', help: '  ' })).toBe(false);
  });

  it('extendType gives help to a field of any kind', () => {
    const base = defineType({ name: 'news', version: 1, label: 'N', fields: { title: text({ label: 'T' }), day: date({ label: 'D' }) }, preview: { title: 'title' }, orderBy: 'day' });
    const extended = extendType(base, { fieldOverrides: { title: { help: 'Heiti fréttarinnar.' }, day: { help: 'Dagurinn sem fréttin er skráð á.' } } });
    expect(extended.fields.title!.help).toBe('Heiti fréttarinnar.');
    expect(extended.fields.day!.help).toBe('Dagurinn sem fréttin er skráð á.');
  });

  it('refuses a conditional line without its field, its value or its words', () => {
    expect(() => text({ label: 'L', helpWhen: [{ field: '', equals: 'a', help: 'x' }] })).toThrow(/names no field/);
    expect(() => text({ label: 'L', helpWhen: [{ field: 'a', equals: null as unknown as string, help: 'x' }] })).toThrow(/to equal/);
    expect(() => text({ label: 'L', helpWhen: [{ field: 'a', equals: 'a', help: ' ' }] })).toThrow(/has no help/);
  });

  it('none of it is in the snapshot or the delivery types', () => {
    const fields = (guided: boolean) => ({
      title: text({ label: 'T', required: true, max: 80, ...(guided ? { help: 'H', target: { words: 8 }, confirmOnCopy: false } : {}) }),
      kind: select({ label: 'K', options: OPTIONS }),
      email: text({ label: 'E', max: 200, ...(guided ? { format: 'email' as const } : {}) }),
      starts: date({ label: 'S', ...(guided ? { confirmOnCopy: false } : {}) }),
      ends: date({ label: 'E', ...(guided ? { helpWhen: [{ field: 'kind', equals: 'event', help: 'Hvenær lýkur?' }] } : {}) }),
      picture: image({ label: 'P', ...(guided ? { minWidth: 1600, minHeight: 900 } : {}) }),
      lines: list(text({ label: 'A', max: 40 }), { label: 'Ls', ...(guided ? { empty: 'Engar línur enn.' } : {}) }),
      other: reference({ label: 'O', to: ['news'], ...(guided ? { words: { choose: 'a', replace: 'b', remove: 'c', search: 'd', none: 'e' } } : {}) }),
    });
    const module = (guided: boolean) =>
      defineModule({
        tenant: 'x',
        locale: 'is',
        branding: { name: 'X' },
        types: [defineType({ name: 'news', version: 1, label: 'N', fields: fields(guided), preview: { title: 'title' }, orderBy: 'starts', ...(guided ? { rules: [{ kind: 'notBefore' as const, field: 'ends', other: 'starts' }] } : {}) })],
        structure: [{ type: 'news', label: 'N', ...(guided ? { empty: 'Engar fréttir ennþá.' } : {}) }],
        site: {},
      });
    expect(moduleSnapshot(module(true))).toEqual(moduleSnapshot(module(false)));
    expect(compareSchema(moduleSnapshot(module(false)), module(true))).toEqual({ errors: [], changes: [] });
    expect(generateDeliveryTypes(module(true).types)).toBe(generateDeliveryTypes(module(false).types));
  });
});

describe('conditional help and rules are checked where the fields meet', () => {
  const type = (fields: Record<string, AnyFieldKind>, rules?: { kind: 'notBefore'; field: string; other: string }[]) =>
    defineType({ name: 'event', version: 1, label: 'E', fields: { title: text({ label: 'T' }), ...fields }, preview: { title: 'title' }, orderBy: 'title', ...(rules ? { rules } : {}) });
  const kind = select({ label: 'K', options: OPTIONS });

  it('accepts a line on a sibling select, text, number, yes/no and date', () => {
    expect(() =>
      type({
        kind,
        free: boolean({ label: 'F' }),
        seats: number({ label: 'S' }),
        ends: date({
          label: 'E',
          helpWhen: [
            { field: 'kind', equals: 'event', help: 'a' },
            { field: 'free', equals: true, help: 'b' },
            { field: 'seats', equals: 0, help: 'c' },
            { field: 'title', equals: 'Jól', help: 'd' },
          ],
        }),
      }),
    ).not.toThrow();
  });

  it('refuses a key that is no sibling, with a clear error', () => {
    expect(() => type({ ends: date({ label: 'E', helpWhen: [{ field: 'category', equals: 'event', help: 'a' }] }) })).toThrow(
      'defineType: type "event": field "ends" has help for when "category" has a value, but "category" is not a field beside it',
    );
    expect(() => type({ ends: date({ label: 'E', helpWhen: [{ field: 'ends', equals: 'x', help: 'a' }] }) })).toThrow(/depends on itself/);
  });

  it('refuses a value the sibling cannot hold: a select value that is no choice, a wrong type, an unreadable kind', () => {
    expect(() => type({ kind, ends: date({ label: 'E', helpWhen: [{ field: 'kind', equals: 'evnt', help: 'a' }] }) })).toThrow(/not one of its choices/);
    expect(() => type({ free: boolean({ label: 'F' }), ends: date({ label: 'E', helpWhen: [{ field: 'free', equals: 'true', help: 'a' }] }) })).toThrow(/holds a boolean/);
    expect(() => type({ pic: image({ label: 'P' }), ends: date({ label: 'E', helpWhen: [{ field: 'pic', equals: 'x', help: 'a' }] }) })).toThrow(/only a text, select, number, yes\/no or date field can be read/);
  });

  it('a group checks its own fields, and an item of a list has no siblings', () => {
    expect(() => group({ label: 'G', fields: { a: text({ label: 'A', helpWhen: [{ field: 'b', equals: 'x', help: 'h' }] }), b: text({ label: 'B' }) } })).not.toThrow();
    expect(() => group({ label: 'G', fields: { a: text({ label: 'A', helpWhen: [{ field: 'title', equals: 'x', help: 'h' }] }) } })).toThrow(/group: field "a" has help for when "title"/);
    expect(() => list(text({ label: 'A', helpWhen: [{ field: 'b', equals: 'x', help: 'h' }] }), { label: 'L' })).toThrow(/an item has no sibling fields/);
  });

  it('a rule names two fields of the same date kind', () => {
    const dates = { starts: date({ label: 'S' }), ends: date({ label: 'E' }), doors: datetime({ label: 'D' }) };
    expect(type(dates, [{ kind: 'notBefore', field: 'ends', other: 'starts' }]).rules).toEqual([{ kind: 'notBefore', field: 'ends', other: 'starts' }]);
    expect(() => type(dates, [{ kind: 'notBefore', field: 'ends', other: 'begins' }])).toThrow(/names "begins", which is not a field/);
    expect(() => type(dates, [{ kind: 'notBefore', field: 'ends', other: 'ends' }])).toThrow(/with itself/);
    expect(() => type(dates, [{ kind: 'notBefore', field: 'doors', other: 'starts' }])).toThrow(/two date fields or two date-and-time fields/);
    expect(() => type(dates, [{ kind: 'notBefore', field: 'title', other: 'starts' }])).toThrow(/two date fields/);
    expect(() => type(dates, [{ kind: 'after' as 'notBefore', field: 'ends', other: 'starts' }])).toThrow(/unknown rule "after"/);
    expect(group({ label: 'G', fields: dates, rules: [{ kind: 'notBefore', field: 'ends', other: 'starts' }] }).rules).toHaveLength(1);
    expect(() => group({ label: 'G', fields: dates, rules: [{ kind: 'notBefore', field: 'ends', other: 'title' }] })).toThrow(/group: a notBefore rule names "title"/);
  });

  it('a rule never refuses: the validators are the same with and without it', () => {
    const dates = { starts: date({ label: 'S' }), ends: date({ label: 'E' }) };
    const ruled = type(dates, [{ kind: 'notBefore', field: 'ends', other: 'starts' }]);
    const backwards = { title: 'T', starts: '2027-02-02', ends: '2027-02-01' };
    expect(ruled.draftValidator().safeParse(backwards).success).toBe(true);
    expect(ruled.publishValidator().safeParse(backwards).success).toBe(true);
  });
});

describe('a text limit binds publishing; a draft keeps what is over it (WR-03)', () => {
  const over = (n: number) => 'a'.repeat(n);

  it('the draft bound: ten times the limit, at least 2,000 and at most 100,000, never under the limit', () => {
    expect(draftLimit(80)).toBe(2_000);
    expect(draftLimit(300)).toBe(3_000);
    expect(draftLimit(5_000)).toBe(50_000);
    expect(draftLimit(20_000)).toBe(100_000);
    expect(draftLimit(250_000)).toBe(250_000);
  });

  it('a draft keeps a text over the limit up to its own bound; publishing refuses it as too big', () => {
    const field = text({ label: 'L', max: 80 });
    expect(field.draftSchema().safeParse(over(81)).success).toBe(true);
    expect(field.draftSchema().safeParse(over(2_000)).success).toBe(true);
    expect(field.draftSchema().safeParse(over(2_001)).success).toBe(false);
    expect(field.publishSchema().safeParse(over(80)).success).toBe(true);
    const refused = field.publishSchema().safeParse(over(81));
    expect(refused.success).toBe(false);
    expect(refused.error!.issues.map((i) => i.code)).toEqual(['too_big']);
  });

  it('everything a draft held before is still a valid draft, and a published value still publishes', () => {
    const field = text({ label: 'L', max: 80, required: true });
    for (const value of ['', 'a', over(80)]) expect(field.draftSchema().safeParse(value).success, String(value.length)).toBe(true);
    expect(field.publishSchema().safeParse(over(80)).success).toBe(true);
    expect(field.publishSchema().safeParse('').success).toBe(false);
    // One line stays one line in a draft too.
    expect(field.draftSchema().safeParse('a\nb').success).toBe(false);
  });

  it('holds inside lists and groups, and through a type: the draft saves, the publication is refused at the item', () => {
    const type = defineType({
      name: 'home',
      version: 1,
      label: 'H',
      fields: {
        title: text({ label: 'T', max: 10 }),
        slogans: list(text({ label: 'S', max: 5 }), { label: 'Ss' }),
        facts: group({ label: 'F', fields: { client: text({ label: 'C', max: 5 }) } }),
      },
      preview: { title: 'title' },
      orderBy: 'title',
    });
    const data = { title: over(11), slogans: [{ _key: 'a', value: over(6) }], facts: { client: over(6) } };
    expect(type.draftValidator().safeParse(data).success).toBe(true);
    const refused = type.publishValidator().safeParse(data);
    expect(refused.success).toBe(false);
    expect(refused.error!.issues.map((i) => [i.code, i.path.join('.')])).toEqual([
      ['too_big', 'title'],
      ['too_big', 'slogans.0.value'],
      ['too_big', 'facts.client'],
    ]);
  });

  it('the snapshot records the publication limit, as before', () => {
    const module = defineModule({
      tenant: 'x',
      locale: 'is',
      branding: { name: 'X' },
      types: [defineType({ name: 'news', version: 1, label: 'N', fields: { title: text({ label: 'T', max: 80 }) }, preview: { title: 'title' }, orderBy: 'title' })],
      structure: [{ type: 'news', label: 'N' }],
      site: {},
    });
    expect(moduleSnapshot(module).types.news!.fields.title).toEqual({ kind: 'text', required: false, max: 80, multiline: false });
  });

  it('upcast data over the limit is still saveable as a draft', () => {
    const type = defineType({
      name: 'note',
      version: 2,
      label: 'N',
      fields: { title: text({ label: 'T', max: 10 }) },
      preview: { title: 'title' },
      orderBy: 'title',
      transforms: { 1: (data) => ({ title: `${(data as { heading: string }).heading} (flutt)` }) },
    });
    const upcast = type.upcast({ heading: over(9) }, 1);
    expect(type.draftValidator().safeParse(upcast).success).toBe(true);
    expect(type.publishValidator().safeParse(upcast).success).toBe(false);
  });
});

describe('formats, targets and picture sizes are options the editor reads', () => {
  it('text carries its format and target, and refuses what it does not know', () => {
    expect(text({ label: 'L', format: 'email' }).format).toBe('email');
    expect(text({ label: 'L', target: { words: 25 } }).target).toEqual({ words: 25 });
    expect((text({ label: 'L', format: 'phone' }).withOptions({ label: 'X' }) as TextField).format).toBe('phone');
    expect('format' in text({ label: 'L' })).toBe(false);
    expect(() => text({ label: 'L', format: 'address' as 'email' })).toThrow(/unknown format/);
    expect(() => text({ label: 'L', format: 'email', multiline: true })).toThrow(/one-line/);
    expect(() => text({ label: 'L', target: { words: 0 } })).toThrow(/whole number above 0/);
    expect(() => text({ label: 'L', target: { words: 5, characters: 5 } as never })).toThrow(/one of the two/);
  });

  it('a format never refuses: a wrong-looking value is a valid draft and a valid publication', () => {
    const field = text({ label: 'L', format: 'email', required: true });
    expect(field.draftSchema().safeParse('ekki netfang').success).toBe(true);
    expect(field.publishSchema().safeParse('ekki netfang').success).toBe(true);
  });

  it('image carries its smallest size, and refuses one that is not pixels', () => {
    const field = image({ label: 'P', minWidth: 1600, minHeight: 900 });
    expect([field.minWidth, field.minHeight]).toEqual([1600, 900]);
    expect((field.withOptions({ label: 'X' }) as ImageField).minWidth).toBe(1600);
    expect('minWidth' in image({ label: 'P' })).toBe(false);
    expect(() => image({ label: 'P', minWidth: 0 })).toThrow(/minWidth/);
    expect(() => image({ label: 'P', minHeight: 1.5 })).toThrow(/minHeight/);
  });

  it('a list and a reference carry the module’s own words, never blank', () => {
    expect(list(text({ label: 'A' }), { label: 'L', empty: 'Engin slagorð enn.' }).empty).toBe('Engin slagorð enn.');
    expect(() => list(text({ label: 'A' }), { label: 'L', empty: ' ' })).toThrow(/empty is blank/);
    const words = { choose: 'Velja verk', replace: 'Skipta um verk', remove: 'Fjarlægja verk', search: 'Leita að verki', none: 'Ekkert verk passar við leitina.' };
    expect(reference({ label: 'R', to: ['project'], words }).words).toEqual(words);
    expect(() => reference({ label: 'R', to: ['project'], words: { ...words, none: '' } })).toThrow(/a word is blank/);
  });
});
