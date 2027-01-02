import { projectRichText, richTextDocSchema } from '@litljomi/rich-text';
import { describe, expect, it } from 'vitest';
import before from '../../../rich-text/src/__tests__/fixtures/delivered-0.2.8.json' with { type: 'json' };
import { ASSET, ENTRY, generateDoc, random } from '../../../rich-text/src/__tests__/generate.ts';
import { compareSchema, defineModule, defineType, extendType, generateDeliveryTypes, group, list, moduleSnapshot, richText, text, type AnyFieldKind, type ProjectionContext, type RichTextComponentOption, type RichTextOptions } from '../index.ts';

// The rich-text field's `code`, `tables` and `components` (decision 122.4): declared, enforced on
// publish, and in the schema snapshot.
const CHART: RichTextComponentOption = { name: 'chart', label: 'Verðþróun, línurit', choices: [{ value: 'bars', label: 'Súlur' }, { value: 'line', label: 'Lína' }] };
const MAP: RichTextComponentOption = { name: 'map', label: 'Kort af svæðinu' };
const field = (o: Partial<RichTextOptions> = {}) => richText({ label: 'Texti', ...o });
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const code = doc({ type: 'paragraph', content: [{ type: 'text', text: 'www', marks: [{ type: 'code' }] }] });
const table = (caption = 'Verð') => doc({ type: 'table', attrs: { caption, headingRow: true, headingColumn: false }, content: [{ type: 'tableRow', content: [{ type: 'tableCell' }] }] });
const component = (attrs: object) => doc({ type: 'component', attrs });
const issues = (f: AnyFieldKind, value: unknown) => {
  const result = f.publishSchema().safeParse(value);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('the declaration', () => {
  it('is on the field only when on, and frozen', () => {
    expect(Object.keys(field())).toEqual(Object.keys(field({ code: false, tables: false })));
    for (const key of ['code', 'tables', 'components']) expect(key in field()).toBe(false);
    const on = field({ code: true, tables: true, components: [CHART, MAP] });
    expect([on.code, on.tables, on.components]).toEqual([true, true, [CHART, MAP]]);
    expect(Object.isFrozen(on.components) && Object.isFrozen(on.components![0]) && Object.isFrozen(on.components![0]!.choices)).toBe(true);
  });
  it.each<[string, unknown, RegExp]>([
    ['an empty list', [], /at least one/],
    ['no list', 'chart', /at least one/],
    ['a name that is no identifier', [{ name: 'Chart A', label: 'x' }], /invalid component name/],
    ['a name twice', [MAP, MAP], /declared twice/],
    ['no label', [{ name: 'map', label: ' ' }], /no label/],
    ['an unknown option', [{ ...MAP, props: {} }], /unknown option "props"/],
    ['no choices in the list', [{ ...MAP, choices: [] }], /empty list of choices/],
    ['a choice that is no identifier', [{ ...MAP, choices: [{ value: 'A b', label: 'x' }] }], /invalid choice/],
    ['a choice twice', [{ ...MAP, choices: [{ value: 'a', label: 'x' }, { value: 'a', label: 'y' }] }], /twice/],
    ['a choice without a label', [{ ...MAP, choices: [{ value: 'a', label: '' }] }], /no label/],
  ])('with %s is refused', (_name, components, message) => {
    expect(() => field({ components: components as RichTextComponentOption[] })).toThrow(message);
  });
  it('is kept and set by extendType, on a rich text alone', () => {
    const base = defineType({ name: 'a', version: 1, label: 'A', fields: { title: text({ label: 'T' }), body: field({ code: true }) }, preview: { title: 'title' }, orderBy: 'title' });
    expect(extendType(base, { fieldOverrides: { body: { tables: true, components: [MAP] } } }).fields.body).toMatchObject({ code: true, tables: true, components: [MAP] });
    for (const o of [{ code: true }, { tables: true }, { components: [MAP] }]) expect(() => extendType(base, { fieldOverrides: { title: o } })).toThrow(/is not rich text/);
  });
});

describe('publishing', () => {
  it('a field without an option refuses what it is for, naming the option; a draft takes it', () => {
    expect(issues(field(), code)).toEqual([': this text may not hold inline code (the field has no code option)']);
    expect(issues(field(), table())).toEqual([': this text may not hold a table (the field has no tables option)']);
    expect(issues(field(), component({ name: 'map' }))).toEqual([': this text may not hold a component (the field has no components option)']);
    for (const value of [code, table(''), component({ name: 'gone', choice: 'x' })]) expect(field().draftSchema().safeParse(value).success).toBe(true);
  });
  it('a node that breaks a rule of its own is still seen by the field: both are reported', () => {
    const bold = doc({ type: 'paragraph', content: [{ type: 'text', text: 'www', marks: [{ type: 'code' }, { type: 'bold' }] }] });
    const rule = 'content.0.content.0.marks: code is combined with a link only';
    expect(issues(field(), bold)).toEqual([rule, ': this text may not hold inline code (the field has no code option)']);
    expect(issues(field({ code: true }), bold)).toEqual([rule]);
    const uneven = table('');
    (uneven.content[0] as { content: object[] }).content.push({ type: 'tableRow', content: [{ type: 'tableCell' }, { type: 'tableCell' }] });
    expect(issues(field({ tables: true }), uneven)).toEqual(['content.0: every row of a table has the same number of cells', 'content.0.attrs.caption: a table needs a caption']);
  });
  it('a field with it takes it, and no other', () => {
    expect(issues(field({ code: true }), code)).toEqual([]);
    expect(issues(field({ tables: true }), table())).toEqual([]);
    expect(issues(field({ components: [MAP] }), component({ name: 'map' }))).toEqual([]);
    expect(issues(field({ code: true, tables: true }), component({ name: 'map' }))).toHaveLength(1);
  });
  it('a table needs its caption', () => {
    for (const caption of ['', '  ']) expect(issues(field({ tables: true }), table(caption))).toEqual(['content.0.attrs.caption: a table needs a caption']);
  });
  it('a component is one the field declares, with one of its choices where it has any', () => {
    const f = field({ components: [CHART, MAP] });
    expect(issues(f, component({ name: 'chart', choice: 'line' }))).toEqual([]);
    expect(issues(f, component({ name: 'chart' }))).toEqual(['content.0.attrs.choice: component "chart" needs a choice']);
    expect(issues(f, component({ name: 'chart', choice: 'pie' }))).toEqual(['content.0.attrs.choice: component "chart" has no choice "pie"']);
    expect(issues(f, component({ name: 'map', choice: 'line' }))).toEqual(['content.0.attrs.choice: component "map" has no choice "line"']);
    expect(issues(f, component({ name: 'gone' }))).toEqual(['content.0.attrs.name: the field has no component "gone"']);
  });
  it('holds inside a list and a group', () => {
    expect(issues(list(field(), { label: 'L' }), [{ _key: 'a', value: table() }])).toHaveLength(1);
    expect(issues(group({ label: 'G', fields: { body: field() } }), { body: code })).toHaveLength(1);
  });
});

const ctx: ProjectionContext = { asset: () => null, entry: () => null };

// Stored documents of the format of before, and what the code of then (`@litljomi/rich-text` 0.2.8) delivered
// of each, byte for byte: written once by that code, never from this one.
it('(a) what was delivered before these options is delivered the same', () => {
  const known: ProjectionContext = {
    asset: (id) => (id === ASSET ? { id, url: 'https://m.is/a.jpg', width: 3, height: 2, mime: 'image/jpeg', alt: '', focal: null, caption: null, credit: null } : null),
    entry: (id) => (id === ENTRY ? { id, type: 'a', slug: 'a', title: 'A', path: '/verk/a' } : null),
  };
  const pinned = before as unknown as { stored: never; delivered: string }[];
  expect(pinned.length).toBeGreaterThan(5);
  for (const { stored, delivered } of pinned) {
    const text = field({ documents: true });
    expect(issues(text, stored)).toEqual([]);
    // The one id is an image here, so a link to it as a file leads nowhere, and is taken off.
    expect(JSON.stringify(projectRichText(stored, { asset: () => ({ url: 'https://m.is/a.jpg', width: 3, height: 2 }), entryPath: () => '/verk/a', file: () => ({ url: 'https://m.is/a.pdf', bytes: 1024, pages: 2 }) }))).toBe(delivered);
    const byField = JSON.stringify(text.project(stored, known));
    expect(byField).toBe(withoutFileLinks(delivered));
  }
});

/** A delivered text as it is where its links to files lead nowhere. */
function withoutFileLinks(delivered: string): string {
  return JSON.stringify(JSON.parse(delivered), (_key, value: unknown) => {
    const node = value as { type?: string; marks?: { attrs?: { file?: unknown } }[] } | null;
    if (node === null || typeof node !== 'object' || node.type !== 'text' || !node.marks) return value;
    const { marks, ...rest } = node;
    const kept = marks.filter((m) => m.attrs?.file === undefined);
    return kept.length > 0 ? { ...rest, marks: kept } : rest;
  });
}

describe('over documents made at random', () => {
  const N = 500;
  it('(a) a text of before is published as it was, and delivered without a trace of the options', () => {
    for (let seed = 1; seed <= N; seed += 1) {
      const made = generateDoc(random(seed));
      const [off, on] = [field({ documents: true }), field({ documents: true, code: true, tables: true, components: [CHART] })];
      expect(issues(off, made), `seed ${seed}`).toEqual([]);
      expect(off.publishSchema().parse(made)).toEqual(made);
      // The options change nothing of a text that uses none of them.
      expect(JSON.stringify(on.project(made, ctx))).toBe(JSON.stringify(off.project(made, ctx)));
      expect(JSON.stringify(off.project(made, ctx))).not.toMatch(/"(code|table|tableRow|tableCell|component)"/);
    }
  });
  it('(b) code, a table or a component is published only by a field with its option', () => {
    const seen = { refused: 0, taken: 0 };
    for (let seed = 1; seed <= N; seed += 1) {
      const r = random(seed);
      const made = generateDoc(r, { extras: true });
      const options: Partial<RichTextOptions> = { documents: true, ...(r.chance(0.6) ? { code: true } : {}), ...(r.chance(0.6) ? { tables: true } : {}), ...(r.chance(0.6) ? { components: [CHART, MAP] } : {}) };
      const result = field(options).publishSchema().safeParse(made);
      // What would be delivered is read as a site reads it: from the JSON, not with the code under test.
      const json = JSON.stringify(projectRichText(made, { asset: () => null, entryPath: () => null }));
      const uses = { code: json.includes('{"type":"code"}'), tables: json.includes('"type":"table"'), components: json.includes('"type":"component"') };
      const allowed = (!uses.code || options.code === true) && (!uses.tables || options.tables === true) && (!uses.components || options.components !== undefined);
      if (!allowed) expect(result.success, `seed ${seed}`).toBe(false);
      seen[result.success ? 'taken' : 'refused'] += 1;
      expect(richTextDocSchema.safeParse(made).success).toBe(true);
    }
    expect(Math.min(seen.refused, seen.taken)).toBeGreaterThan(40);
  });
});

describe('the schema snapshot', () => {
  const moduleWith = (body: Partial<RichTextOptions>, version = 1) =>
    defineModule({ tenant: 'fixture', locale: 'is', branding: { name: 'F' }, structure: [], site: {}, types: [defineType({ name: 'a', version, label: 'A', fields: { title: text({ label: 'T' }), body: field(body) }, preview: { title: 'title' }, orderBy: 'title', ...(version === 2 ? { transforms: { 1: (d: unknown) => d as Record<string, unknown> } } : {}) })] });
  const compare = (before: Partial<RichTextOptions>, after: Partial<RichTextOptions>, version = 1) => compareSchema(moduleSnapshot(moduleWith(before)), moduleWith(after, version));

  it('records a field without the options as it always was', () => {
    expect(moduleSnapshot(moduleWith({ images: true, documents: true })).types.a!.fields.body).toEqual({ kind: 'richText', required: false });
  });
  it('records each option while it is on: a component by its name and its choices’ values, without labels', () => {
    expect(moduleSnapshot(moduleWith({ code: true, tables: true, components: [CHART, MAP] })).types.a!.fields.body).toEqual({ kind: 'richText', required: false, code: true, tables: true, components: { chart: ['bars', 'line'], map: [] } });
  });
  const oneChoice: RichTextComponentOption = { ...CHART, choices: [CHART.choices![0]!] };
  it.each<[string, Partial<RichTextOptions>, Partial<RichTextOptions>, string]>([
    ['code', { code: true }, {}, 'a.body: code no longer allowed'],
    ['tables', { tables: true }, {}, 'a.body: tables no longer allowed'],
    ['the components', { components: [CHART, MAP] }, {}, 'a.body: component "chart" removed'],
    ['a component', { components: [CHART, MAP] }, { components: [CHART] }, 'a.body: component "map" removed'],
    ['a choice', { components: [CHART] }, { components: [oneChoice] }, 'a.body: component "chart" choice "line" removed'],
    ['every choice', { components: [CHART] }, { components: [{ name: 'chart', label: 'x' }] }, 'a.body: component "chart" choice "bars" removed'],
  ])('taking %s away is breaking, and passes with a version and a transform', (_name, before, after, message) => {
    expect(compare(before, after).errors.join('\n')).toContain(`${message}: a breaking change`);
    expect(compare(before, after, 2).errors).toEqual([]);
  });
  it('so is asking for a choice where none was: what is published has none', () => {
    expect(compare({ components: [MAP] }, { components: [{ ...MAP, choices: CHART.choices! }] }).errors.join()).toContain('component "map" now needs a choice');
  });
  it.each<[string, Partial<RichTextOptions>, Partial<RichTextOptions>, string[]]>([
    ['the options', {}, { code: true, tables: true, components: [MAP] }, ['a.body: code now allowed', 'a.body: tables now allowed', 'a.body: component "map" added']],
    ['a component', { components: [MAP] }, { components: [MAP, CHART] }, ['a.body: component "chart" added']],
    ['a choice', { components: [oneChoice] }, { components: [CHART] }, ['a.body: component "chart" choice "line" added']],
    ['another label', { components: [MAP] }, { components: [{ ...MAP, label: 'Kort' }] }, []],
  ])('adding %s is free', (_name, before, after, changes) => {
    expect(compare(before, after)).toEqual({ errors: [], changes });
  });
  it('agrees with the publish validator: what is published before a free change is still valid after it', () => {
    const steps: [Partial<RichTextOptions>, Partial<RichTextOptions>][] = [[{}, { code: true, tables: true, components: [CHART, MAP] }], [{ components: [MAP] }, { components: [MAP, CHART] }], [{ components: [oneChoice] }, { components: [CHART] }]];
    for (const [before, after] of steps) {
      expect(compare(before, after).errors).toEqual([]);
      for (let seed = 1; seed <= 200; seed += 1) {
        const made = generateDoc(random(seed), { extras: true });
        if (issues(field(before), made).length === 0) expect(issues(field(after), made), `seed ${seed}`).toEqual([]);
      }
    }
  });
});

it('a site’s generated types are the same with the options: the renderer’s own type knows the nodes', () => {
  const types = (o: Partial<RichTextOptions>) => generateDeliveryTypes([defineType({ name: 'a', version: 1, label: 'A', fields: { title: text({ label: 'T' }), body: field(o) }, preview: { title: 'title' }, orderBy: 'title' })]);
  expect(types({ code: true, tables: true, components: [CHART] })).toBe(types({}));
  expect(types({})).toContain('body: ProjectedRichTextDoc | null;');
});
