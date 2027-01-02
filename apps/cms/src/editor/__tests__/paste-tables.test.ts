// @vitest-environment jsdom
// A table pasted into a field that takes tables (decision 122.4), as Excel, Word and Google put one on
// the clipboard; and that a field without the option is given what it always was.
import { RICH_TEXT_TABLE_MAX_CAPTION, RICH_TEXT_TABLE_MAX_COLUMNS, RICH_TEXT_TABLE_MAX_ROWS, richTextDocSchema } from '@litljomi/rich-text';
import { COMPONENT_KEY, richTextExtensions, richTextJSON } from '@litljomi/rich-text/editor';
import { generateJSON } from '@tiptap/react';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { droppedNotice, normalizePastedHtml, type Takes } from '../form/paste';

type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string; marks?: { type: string }[] };
const TAKES: Takes = { tables: true, components: ['map'] };
const read = (html: string, takes: Takes = TAKES) => {
  const { html: tidied, dropped } = normalizePastedHtml(html, takes);
  const doc = richTextJSON({ getJSON: () => generateJSON(tidied, richTextExtensions({ code: true, tables: takes.tables, components: takes.components })) }) as Node;
  expect(richTextDocSchema.safeParse(doc).error?.issues ?? []).toEqual([]);
  return { doc, dropped, tables: (doc.content ?? []).filter((n) => n.type === 'table') };
};
const textOf = (node: Node): string => node.text ?? (node.content ?? []).map(textOf).join('');
const cells = (table: Node | undefined) => (table?.content ?? []).map((row) => (row.content ?? []).map(textOf));

// Shortened from what each puts on the clipboard.
const EXCEL = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style>td{mso-number-format:General;}</style></head><body><!--StartFragment-->
<table border=0 cellpadding=0 cellspacing=0 width=192 style='border-collapse:collapse;width:144pt'><col width=64 span=3 style='width:48pt'>
 <tr height=20><td colspan=2 height=20 class=xl65 width=128 style='font-weight:700;text-align:center;background:yellow'>Sameinað</td><td class=xl66 style='color:red'>C1</td></tr>
 <tr height=20><td rowspan=2 class=xl65>A2</td><td>B2<br>önnur lína</td><td>&nbsp;</td></tr>
 <tr height=20><td>B3</td><td align=right>1.500</td></tr>
 <![if supportMisalignedColumns]><tr height=0 style='display:none'><td width=64></td><td width=64></td><td width=64></td></tr><![endif]>
</table><!--EndFragment--></body></html>`;
const WORD = `<p class=MsoNormal>Á undan<o:p></o:p></p><table class=MsoTableGrid border=1><tr><td width=301 valign=top style='width:225.4pt'><p class=MsoNormal><b>Nafn<o:p></o:p></b></p></td><td><p class=MsoNormal>Gildi</p><p class=MsoNormal>í tveimur málsgreinum</p></td></tr><tr><td><ul><li>eitt</li><li>tvö</li></ul></td><td><img src="file:///C:/a.png"><a href="https://visir.is/">visir</a></td></tr></table><p class=MsoNormal>Á eftir</p>`;
const SHEETS = `<meta charset='utf-8'><google-sheets-html-origin><style type="text/css"><!--td {border: 1px solid #cccccc;}--></style><table cellspacing="0" dir="ltr" border="1" data-sheets-root="1"><colgroup><col width="100"/><col width="100"/></colgroup><tbody><tr style="height:21px;"><td style="font-weight:bold;" data-sheets-value="x">Ár</td><td style="font-style:italic;">Fjöldi</td></tr><tr><td>2024</td><td>12</td></tr></tbody></table></google-sheets-html-origin>`;
const DOCS = `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1"><div dir="ltr" align="left"><table style="border:none"><colgroup><col width="301"/></colgroup><tbody><tr style="height:0pt"><td style="border-left:solid #000 1pt"><p dir="ltr"><span style="font-size:11pt;font-weight:700;">a</span></p></td><td><p dir="ltr"><span style="font-weight:400">b</span></p></td></tr></tbody></table></div></b>`;

describe('a field that takes tables', () => {
  it('Excel: merged cells are split, a line break is a space, and its looks are left behind', () => {
    const { doc, tables, dropped } = read(EXCEL);
    expect(cells(tables[0])).toEqual([['Sameinað', '', 'C1'], ['A2', 'B2 önnur lína', ''], ['', 'B3', '1.500']]);
    expect(tables[0]!.attrs).toEqual({ caption: '', headingRow: false, headingColumn: false });
    expect(tables[0]!.content![0]!.content![0]!.content![0]!.marks).toEqual([{ type: 'bold' }]);
    expect(doc.content).toHaveLength(1);
    expect(droppedNotice(dropped)).toBeNull();
  });
  it('Word: paragraphs and lists in a cell are one line, and a picture is said to be left out', () => {
    const { doc, tables, dropped } = read(WORD);
    expect((doc.content ?? []).map((n) => n.type)).toEqual(['paragraph', 'table', 'paragraph']);
    expect(cells(tables[0])).toEqual([['Nafn', 'Gildi í tveimur málsgreinum'], ['eitt tvö', 'visir']]);
    expect(droppedNotice(dropped)).toBe(t.editor.richText.droppedImages);
  });
  it('Google Sheets and Docs', () => {
    const sheet = read(SHEETS).tables[0]!;
    expect(cells(sheet)).toEqual([['Ár', 'Fjöldi'], ['2024', '12']]);
    expect(sheet.content![0]!.content!.map((c) => c.content![0]!.marks)).toEqual([[{ type: 'bold' }], [{ type: 'italic' }]]);
    const docs = read(DOCS).tables[0]!;
    expect(cells(docs)).toEqual([['a', 'b']]);
  });
  it('headings of a web page’s table are the table’s own, and its caption comes with it', () => {
    const both = read('<table><caption>Opnunar\n tímar</caption><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><th>c</th><td>d</td></tr><tr><th>e</th><td>f</td></tr></tbody></table>').tables[0]!;
    expect(both.attrs).toEqual({ caption: 'Opnunar tímar', headingRow: true, headingColumn: true });
    // A heading cell in the middle is an ordinary one.
    expect(read('<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><th>d</th></tr></table>').tables[0]!.attrs).toEqual({ caption: '', headingRow: false, headingColumn: false });
  });
  it('a caption too long to be one stands over the table, whole', () => {
    const long = 'orð '.repeat(RICH_TEXT_TABLE_MAX_CAPTION).trim();
    const { doc } = read(`<table><caption>${long}</caption><tr><td>a</td><td>b</td></tr></table>`);
    expect((doc.content ?? []).map((n) => [n.type, n.type === 'table' ? n.attrs!.caption : textOf(n)])).toEqual([['paragraph', long], ['table', '']]);
  });
  it('rows of different lengths are filled out, a table in a cell is its words, and code is kept', () => {
    const { tables } = read('<table><tr><td>a</td></tr><tr><td><code>www</code></td><td><table><tr><td>x</td><td>y</td></tr></table></td><td>c</td></tr></table>');
    expect(tables).toHaveLength(1);
    expect(cells(tables[0])).toEqual([['a', '', ''], ['www', 'x y', 'c']]);
    expect(JSON.stringify(tables[0])).toContain('"marks":[{"type":"code"}]');
  });
  it('one cell of a spreadsheet is words', () => {
    const { doc } = read('<table><tr><td>1.500 kr.</td></tr></table>');
    expect(doc.content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: '1.500 kr.' }] }]);
  });
  it.each([
    ['columns', `<table><tr>${'<td>x</td>'.repeat(RICH_TEXT_TABLE_MAX_COLUMNS + 1)}</tr></table>`],
    ['merged columns', `<table><tr><td>a</td><td colspan="999999999">x</td></tr></table>`],
    ['rows', `<table>${'<tr><td>x</td><td>y</td></tr>'.repeat(RICH_TEXT_TABLE_MAX_ROWS + 1)}</table>`],
  ])('one with too many %s is left out whole and said to be; the words around it come', (_name, table) => {
    const { doc, dropped } = read(`<p>á undan</p>${table}<p>á eftir</p>`);
    expect((doc.content ?? []).map(textOf)).toEqual(['á undan', 'á eftir']);
    expect(droppedNotice(dropped)).toBe(t.editor.richText.tableTooLarge.replace('{columns}', '12').replace('{rows}', '100'));
  });
  it('a hidden row with words is a row; only one without any is left out', () => {
    expect(cells(read('<table><tr><td>a</td><td>b</td></tr><tr style="display:none"><td>falin</td><td>lína</td></tr><tr style="display:none"><td></td><td></td></tr></table>').tables[0])).toEqual([['a', 'b'], ['falin', 'lína']]);
  });
  it('cells merged downwards over a row without cells of its own end where they did', () => {
    expect(cells(read('<table><tr><td rowspan="2">A</td><td rowspan="2">B</td></tr><tr></tr><tr><td>C</td><td>D</td></tr></table>').tables[0])).toEqual([['A', 'B'], ['', ''], ['C', 'D']]);
    // A hidden row without words is under the merge too, and takes its place with it when it goes.
    expect(cells(read('<table><tr><td rowspan="2">A</td><td>B</td></tr><tr style="display:none"><td></td></tr><tr><td>C</td><td>D</td></tr></table>').tables[0])).toEqual([['A', 'B'], ['C', 'D']]);
  });
  it('a caption over no cells is a paragraph', () => {
    expect(read('<table><caption>Heiti</caption><tr></tr></table>').doc.content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'Heiti' }] }]);
  });
  it('a cell said to reach past the last row ends there', () => {
    expect(cells(read('<table><tr><td rowspan="99999999">a</td><td>b</td></tr><tr><td>c</td></tr></table>').tables[0])).toEqual([['a', 'b'], ['', 'c']]);
  });
});

it('a component of another field, or from outside, is left out with words', () => {
  const html = (name: string, key: string) => `<p>a</p><div data-rt-component="${name}" data-key="${key}"></div>`;
  for (const [name, key] of [['chart', COMPONENT_KEY], ['map', 'x']] as const) {
    const { doc, dropped } = read(html(name, key));
    expect(JSON.stringify(doc)).not.toContain('component');
    expect(droppedNotice(dropped)).toBe(t.editor.richText.droppedComponent);
  }
  const { doc, dropped } = read(html('map', COMPONENT_KEY));
  expect(doc.content).toContainEqual({ type: 'component', attrs: { name: 'map' } });
  expect(droppedNotice(dropped)).toBeNull();
});

describe('a field without the options', () => {
  // The tidied HTML of each, as the code before these options gave it.
  it.each([['Excel', EXCEL], ['Word', WORD], ['Google Sheets', SHEETS], ['Google Docs', DOCS]])('%s: the cells are paragraphs, and it is said', (_name, html) => {
    const { html: tidied, dropped } = normalizePastedHtml(html);
    expect(tidied).not.toMatch(/<(table|td|tr)/);
    expect(Object.keys(dropped)).toEqual(['images', 'tables']);
    expect(dropped.tables).toBe(true);
    const doc = generateJSON(tidied, richTextExtensions()) as Node;
    expect(JSON.stringify(doc)).not.toMatch(/"(table|code|component)"/);
    expect(tidied).toMatchSnapshot();
  });
});
