import { describe, expect, it } from 'vitest';
import { RICH_TEXT_TABLE_MAX_CAPTION, RICH_TEXT_TABLE_MAX_COLUMNS, RICH_TEXT_TABLE_MAX_ROWS, fileLinkRefs, optionalNodes, projectRichText, richTextDocSchema, toPlainText, type RichTextDoc } from '../index.ts';
import { ASSET, ENTRY, generateDoc, random } from './generate.ts';

// Inline code, a table and a component in the format (decision 122.4; architecture §5.4).
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const para = (...content: unknown[]) => ({ type: 'paragraph', content });
const text = (words: string, ...marks: unknown[]) => ({ type: 'text', text: words, ...(marks.length > 0 ? { marks } : {}) });
const cell = (...content: unknown[]) => (content.length > 0 ? { type: 'tableCell', content } : { type: 'tableCell' });
const row = (...content: unknown[]) => ({ type: 'tableRow', content });
const attrs = { caption: 'Verð', headingRow: true, headingColumn: false };
const table = (rows: unknown[], over: Record<string, unknown> = {}) => ({ type: 'table', attrs: { ...attrs, ...over }, content: rows });
const component = (over: Record<string, unknown> = {}) => ({ type: 'component', attrs: { name: 'price-chart', ...over } });
const ok = (value: unknown) => richTextDocSchema.safeParse(value).success;
const CODE = { type: 'code' };
const LINK = { type: 'link', attrs: { href: 'https://example.is/' } };

describe('inline code', () => {
  it('stands alone or on the words of a link', () => {
    expect(ok(doc(para(text('www', CODE))))).toBe(true);
    expect(ok(doc(para(text('www', LINK, CODE))))).toBe(true);
    expect(ok(doc(para(text('www', CODE, LINK))))).toBe(true);
  });
  it.each(['bold', 'italic'])('is refused with %s', (type) => {
    expect(ok(doc(para(text('www', CODE, { type }))))).toBe(false);
    expect(ok(doc(para(text('www', { type }, CODE))))).toBe(false);
  });
  it('has no attributes', () => expect(ok(doc(para(text('x', { type: 'code', attrs: { lang: 'js' } }))))).toBe(false));
});

describe('a table', () => {
  const one = [row(cell(text('a')))];
  it('is rectangular, with at least one row and one cell', () => {
    expect(ok(doc(table([row(cell(text('a')), cell()), row(cell(), cell(text('b', CODE, LINK)))])))).toBe(true);
    expect(ok(doc(table([row(cell(), cell()), row(cell())])))).toBe(false);
    expect(ok(doc(table([])))).toBe(false);
    expect(ok(doc(table([row()])))).toBe(false);
  });
  it('is within its bounds', () => {
    const of = (rows: number, columns: number) => doc(table(Array.from({ length: rows }, () => row(...Array.from({ length: columns }, () => cell())))));
    expect(ok(of(RICH_TEXT_TABLE_MAX_ROWS, RICH_TEXT_TABLE_MAX_COLUMNS))).toBe(true);
    expect(ok(of(RICH_TEXT_TABLE_MAX_ROWS + 1, 1))).toBe(false);
    expect(ok(of(1, RICH_TEXT_TABLE_MAX_COLUMNS + 1))).toBe(false);
  });
  it('has a caption of one line, which may be empty in the format', () => {
    expect(ok(doc(table(one, { caption: '' })))).toBe(true);
    expect(ok(doc(table(one, { caption: 'x'.repeat(RICH_TEXT_TABLE_MAX_CAPTION) })))).toBe(true);
    for (const caption of ['x'.repeat(RICH_TEXT_TABLE_MAX_CAPTION + 1), 'a\nb', 'a\rb', 'a\u2028b', 'a\u2029b', undefined, null]) expect(ok(doc(table(one, { caption })))).toBe(false);
  });
  it.each([
    ['a line break', cell({ type: 'hardBreak' })],
    ['a line break in its text', cell(text('a\nb'))],
    ['a line separator in its text', cell(text('a\u2028b'))],
    ['a paragraph separator in its text', cell(text('a\u2029b'))],
    ['a block', cell(para(text('a')))],
    ['an image', cell({ type: 'image', attrs: { asset: { _ref: ASSET, _kind: 'asset' }, alt: '' } })],
    ['a table', cell(table(one))],
    ['a merged cell', { ...cell(), attrs: { colspan: 2 } }],
    ['even the attributes the editor keeps', { ...cell(), attrs: { colspan: 1, rowspan: 1, colwidth: null } }],
    ['a heading cell of its own', { type: 'tableHeader' }],
  ])('refuses %s in a cell', (_name, bad) => expect(ok(doc(table([row(bad)])))).toBe(false));
  it('refuses any other attribute of the table', () => {
    for (const over of [{ width: 300 }, { headingRow: 'true' }, { headingColumn: undefined }, { color: 'red' }]) expect(ok(doc(table(one, over)))).toBe(false);
  });
});

describe('a component', () => {
  it('is a name and an optional choice', () => {
    expect(ok(doc(component()))).toBe(true);
    expect(ok(doc(component({ choice: '2024' })))).toBe(true);
  });
  it.each([{ name: 'Chart' }, { name: '1a' }, { name: '' }, { name: 'a b' }, { name: '<b>' }, { name: 'a'.repeat(65) }, { choice: '' }, { choice: null }, { choice: 'A' }, { text: 'x' }, { props: {} }])('refuses %j', (over) => expect(ok(doc(component(over)))).toBe(false));
  it('never carries content', () => {
    expect(ok(doc({ ...component(), content: [] }))).toBe(false);
    expect(ok(doc({ ...component(), content: [para(text('x'))] }))).toBe(false);
    expect(ok(doc({ ...component(), text: 'x' }))).toBe(false);
  });
});

it.each([
  ['a table', table([row(cell())])],
  ['a component', component()],
])('%s stands only in the document itself', (_name, block) => {
  expect(ok(doc(block))).toBe(true);
  expect(ok(doc({ type: 'blockquote', content: [block] }))).toBe(false);
  expect(ok(doc({ type: 'bulletList', content: [{ type: 'listItem', content: [para(), block] }] }))).toBe(false);
  expect(ok(doc(para(block)))).toBe(false);
});

describe('a refused document names the place', () => {
  const issues = (value: unknown) => richTextDocSchema.safeParse(value).error!.issues.map((i) => [i.code, i.path.join('.'), i.message]);
  it('the block, when it is no block of the format', () => {
    for (const bad of [{ type: 'carousel' }, { type: 'constructor' }, null, 'x', { type: 'blockquote', content: [table([row(cell())])] }]) expect(issues(doc(para(), bad))).toEqual([['invalid_union', 'content.1', 'Invalid input']]);
  });
  it('the very spot, when only a rule of its own is not met', () => {
    expect(issues(doc(table([row(cell(), cell()), row(cell())])))).toEqual([['custom', 'content.0', 'every row of a table has the same number of cells']]);
    expect(issues(doc({ type: 'blockquote', content: [para(text('x', CODE, { type: 'bold' }))] }))).toEqual([['custom', 'content.0.content.0.content.0.marks', 'code is combined with a link only']]);
    expect(issues(doc(para(), { type: 'paragraph', extra: 1 }))).toEqual([['unrecognized_keys', 'content.1', expect.any(String)]]);
    expect(issues(doc(para(text(''))))).toEqual([['too_small', 'content.0.content.0.text', expect.any(String)]]);
  });
});

const mixed = doc(
  para(text('Settu '), text('www', CODE), text(' í reitinn')),
  table([row(cell(text('Nafn')), cell(text('Gildi'))), row(cell(), cell(text('skjal', { type: 'link', attrs: { asset: { _ref: ASSET, _kind: 'asset' } } }))), row(cell(), cell())]),
  component({ choice: 'wide' }),
) as RichTextDoc;

describe('what reads a document', () => {
  it('plain text: the caption and the cells are text, a component only what it is given', () => {
    expect(toPlainText(mixed)).toBe('Settu www í reitinn\n\nVerð\nNafn | Gildi\n | skjal');
    expect(toPlainText(mixed, ({ name, choice }) => `[${name} ${choice}]`)).toBe('Settu www í reitinn\n\nVerð\nNafn | Gildi\n | skjal\n\n[price-chart wide]');
  });
  it('file links are found in cells', () => expect(fileLinkRefs(mixed)).toEqual([ASSET]));
  it('says which of the three it holds', () => {
    expect(optionalNodes(mixed)).toEqual({ code: true, tables: true, components: true });
    expect(optionalNodes(doc(table([row(cell(text('a', CODE)))])) as RichTextDoc)).toEqual({ code: true, tables: true, components: false });
    expect(optionalNodes(doc({ type: 'bulletList', content: [{ type: 'listItem', content: [para(text('a', CODE))] }] }) as RichTextDoc)).toEqual({ code: true, tables: false, components: false });
  });
  it('the projection resolves links in cells and delivers the rest as it is stored', () => {
    const entry = { type: 'link', attrs: { entry: { _ref: ENTRY, _kind: 'entry' } } };
    const source = doc(table([row(cell(text('a', entry, CODE)), cell(text('b', { type: 'link', attrs: { asset: { _ref: ASSET, _kind: 'asset' } } })))]), component()) as RichTextDoc;
    const resolver = { asset: () => null, entryPath: () => '/verk/a', file: () => ({ url: 'https://m.is/a.pdf', bytes: 10, pages: 2 }) };
    expect(projectRichText(source, resolver).content).toEqual([
      table([row(cell(text('a', { type: 'link', attrs: { href: '/verk/a' } }, CODE)), cell(text('b', { type: 'link', attrs: { href: 'https://m.is/a.pdf', file: { bytes: 10, pages: 2 } } })))]),
      component(),
    ]);
    // Unresolved: the words stay, in code still, and the table stays rectangular.
    expect(projectRichText(source, { asset: () => null, entryPath: () => null }).content[0]).toEqual(table([row(cell(text('a', CODE)), cell(text('b')))]));
  });
});

describe('over documents made at random', () => {
  const N = 400;
  it('(c), (d) a document with the new nodes is valid exactly as made, and survives a projection', () => {
    for (let seed = 1; seed <= N; seed += 1) {
      const made = generateDoc(random(seed), { extras: true });
      const parsed = richTextDocSchema.safeParse(made);
      expect(parsed.success, `seed ${seed}`).toBe(true);
      expect(parsed.data).toEqual(made);
      const delivered = projectRichText(made, { asset: () => ({ url: 'https://m.is/a.jpg', width: 1, height: 1 }), entryPath: () => null });
      const kinds = (d: { content: { type: string }[] }) => d.content.filter((b) => b.type === 'table' || b.type === 'component').map((b) => b.type);
      expect(kinds(delivered)).toEqual(kinds(made));
      for (const block of delivered.content) {
        if (block.type === 'component') expect(Object.keys(block).sort()).toEqual(['attrs', 'type']);
        if (block.type === 'table') expect(new Set(block.content.map((r) => r.content.length)).size).toBe(1);
      }
    }
  });
  it('(c), (d) one cell fewer, or anything in a component, and it is refused', () => {
    let tables = 0;
    let components = 0;
    for (let seed = 1; seed <= N; seed += 1) {
      const made = generateDoc(random(seed), { extras: true });
      for (const [i, block] of made.content.entries()) {
        const broken = structuredClone(made);
        const target = broken.content[i]!;
        if (block.type === 'table' && block.content.length > 1) {
          (target as typeof block).content[0]!.content.push({ type: 'tableCell' });
          tables += 1;
        } else if (block.type === 'component') {
          Object.assign(target, { content: [{ type: 'paragraph' }] });
          components += 1;
        } else continue;
        expect(ok(broken), `seed ${seed}`).toBe(false);
      }
    }
    expect(Math.min(tables, components)).toBeGreaterThan(50);
  });
});
