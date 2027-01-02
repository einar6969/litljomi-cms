import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { ProjectedRichTextDoc } from '../project.ts';
import { RichText, type RichTextComponents } from '../render.tsx';

// The renderer and the nodes of decision 122.4 and 122.5.
const html = (content: unknown[], components?: RichTextComponents) => renderToStaticMarkup(<RichText doc={{ type: 'doc', content } as unknown as ProjectedRichTextDoc} components={components} />);
const text = (words: string, ...marks: unknown[]) => ({ type: 'text', text: words, ...(marks.length > 0 ? { marks } : {}) });
const cell = (...content: unknown[]) => ({ type: 'tableCell', ...(content.length > 0 ? { content } : {}) });
const row = (...content: unknown[]) => ({ type: 'tableRow', content });
const table = (attrs: object, ...content: unknown[]) => ({ type: 'table', attrs: { caption: 'Verð', headingRow: false, headingColumn: false, ...attrs }, content });
const rows = [row(cell(text('a')), cell(text('b'))), row(cell(text('c')), cell())];

it('draws code as <code>, inside a link too, with its text escaped', () => {
  expect(html([{ type: 'paragraph', content: [text('<b>', { type: 'code' })] }])).toBe('<p><code>&lt;b&gt;</code></p>');
  expect(html([{ type: 'paragraph', content: [text('x', { type: 'link', attrs: { href: '/x' } }, { type: 'code' })] }])).toBe('<p><a href="/x"><code>x</code></a></p>');
});

it.each([
  [{}, '<tbody><tr><td>a</td><td>b</td></tr><tr><td>c</td><td></td></tr></tbody>'],
  [{ headingRow: true }, '<thead><tr><th scope="col">a</th><th scope="col">b</th></tr></thead><tbody><tr><td>c</td><td></td></tr></tbody>'],
  [{ headingColumn: true }, '<tbody><tr><th scope="row">a</th><td>b</td></tr><tr><th scope="row">c</th><td></td></tr></tbody>'],
  [{ headingRow: true, headingColumn: true }, '<thead><tr><th scope="col">a</th><th scope="col">b</th></tr></thead><tbody><tr><th scope="row">c</th><td></td></tr></tbody>'],
])('draws a table with its headings (%j) in one frame, and nothing of how it looks', (attrs, inner) => {
  expect(html([table(attrs, ...rows)])).toBe(`<div class="cms-table"><table><caption>Verð</caption>${inner}</table></div>`);
});

it('a table of one heading row has no empty body, and one without a caption no empty caption', () => {
  expect(html([table({ headingRow: true, caption: '' }, rows[0])])).toBe('<div class="cms-table"><table><thead><tr><th scope="col">a</th><th scope="col">b</th></tr></thead></table></div>');
});

it('marks and links in a cell are drawn as anywhere else, a document with its facts', () => {
  const file = { type: 'link', attrs: { href: 'https://m.is/a.pdf', file: { bytes: 1024, pages: 1 } } };
  expect(html([table({}, row(cell(text('a', { type: 'bold' }), text('b', file))))])).toContain('<td><strong>a</strong><a href="https://m.is/a.pdf" target="_blank" rel="noopener noreferrer">b<span class="cms-file-facts"> (PDF, 1\u00a0KB, 1\u00a0síða)</span></a></td>');
});

it('a component is the site’s own, given its choice', () => {
  const components: RichTextComponents = { chart: ({ choice }) => <figure>{choice ?? 'none'}</figure> };
  const of = (attrs: object) => html([{ type: 'component', attrs }], components);
  expect(of({ name: 'chart', choice: 'bars' })).toBe('<figure>bars</figure>');
  expect(of({ name: 'chart' })).toBe('<figure>none</figure>');
});

it.each(['map', 'constructor', 'to-string', '__proto__'])('a component the site has none for (%s) draws nothing, and fails nothing', (name) => {
  const around = [{ type: 'paragraph', content: [text('a')] }, { type: 'component', attrs: { name } }, { type: 'paragraph', content: [text('b')] }];
  expect(html(around, { chart: () => <hr /> })).toBe('<p>a</p><p>b</p>');
  expect(html(around)).toBe('<p>a</p><p>b</p>');
});

it('a mark the renderer does not know keeps its words, and a block it does not know is passed over', () => {
  expect(html([{ type: 'paragraph', content: [text('a '), text('b', { type: 'sparkle' }), text('c', { type: 'bold' }, { type: 'sparkle' })] }, { type: 'carousel', content: [] }, { type: 'paragraph', content: [text('d')] }])).toBe('<p>a b<strong>c</strong></p><p>d</p>');
});
