import { Editor, getSchema } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { addColumnAfter, addRowAfter, CellSelection, deleteColumn, deleteRow, TableMap } from '@tiptap/pm/tables';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RICH_TEXT_TABLE_MAX_COLUMNS, RICH_TEXT_TABLE_MAX_ROWS, richTextDocSchema } from '../index.ts';
import { COMPONENT_KEY, insertBlocks, richTextExtensions, richTextJSON, type RichTextEditorOptions } from '../tiptap.ts';
import { generateDoc, random } from './generate.ts';

// The editor with inline code, tables and components (decision 122.4).
globalThis.ClipboardEvent ??= class extends Event {
  clipboardData = null;
} as unknown as typeof ClipboardEvent;
// jsdom measures nothing; what scrolls the caret into view asks for it.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

const ALL: RichTextEditorOptions = { code: true, tables: true, components: ['chart', 'map'] };
const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});
function open(options: RichTextEditorOptions, content: unknown = '<p></p>'): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({ extensions: richTextExtensions(options), content: content as never, element });
  editors.push(editor);
  return editor;
}
/** What would be saved, which the format must take. */
function saved(editor: Editor): { type: string; attrs?: Record<string, unknown>; content?: never[] }[] {
  const json = richTextJSON(editor);
  const parsed = richTextDocSchema.safeParse(json);
  expect(parsed.success, JSON.stringify({ issues: parsed.error?.issues, json }).slice(0, 1500)).toBe(true);
  editor.state.doc.check();
  return parsed.data!.content as never;
}
const textOf = (node: unknown): string => {
  const n = node as { text?: string; content?: unknown[] };
  return n.text ?? (n.content ?? []).map(textOf).join('');
};
const cells = (node: unknown): string[][] => (node as { content: { content: unknown[] }[] }).content.map((row) => row.content.map(textOf));
const html = (rows: string[][]) => `<table><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const press = (editor: Editor, key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  editor.view.dom.dispatchEvent(event);
  return event.defaultPrevented;
};
/** The caret at the start of the nth text with these words (or the nth cell). */
const caretIn = (editor: Editor, n: number) => {
  let seen = -1;
  let at = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'tableCell' && ++seen === n) at = pos + 1;
  });
  editor.commands.setTextSelection(at);
};
const type = (editor: Editor, words: string) => {
  for (const letter of words) {
    const { from, to } = editor.state.selection;
    if (!editor.view.someProp('handleTextInput', (f) => f(editor.view, from, to, letter, () => editor.state.tr.insertText(letter, from, to)))) editor.view.dispatch(editor.state.tr.insertText(letter, from, to));
  }
};
const caretCell = (editor: Editor) => textOf(editor.state.selection.$from.parent.toJSON());

describe('a field with none of the options', () => {
  it('has the schema, the extensions and the keys it had', () => {
    const plain = getSchema(richTextExtensions());
    expect(Object.keys(plain.nodes)).toEqual(Object.keys(getSchema(richTextExtensions({ code: false, tables: false, components: [] })).nodes));
    expect(Object.keys(plain.nodes).sort()).toEqual(['blockquote', 'bulletList', 'doc', 'hardBreak', 'heading', 'image', 'listItem', 'orderedList', 'paragraph', 'text']);
    expect(Object.keys(plain.marks).sort()).toEqual(['bold', 'italic', 'link']);
    expect(plain.nodes.doc!.spec.content).toBe('block+');
    expect(richTextExtensions().map((e) => e.name)).toEqual(['starterKit', 'link', 'orderedList', 'image']);
  });
  it('backticks are letters, Tab and Mod-E are not its keys, and a pasted table or code is only its words', () => {
    const editor = open({});
    type(editor, 'a `b` c');
    expect(press(editor, 'Tab')).toBe(false);
    expect(press(editor, 'e', { ctrlKey: true })).toBe(false);
    expect(saved(editor)).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'a `b` c' }] }]);
    const pasted = open({});
    pasted.view.pasteHTML('<p>x <code>y</code></p><table><tr><td>z</td></tr></table>');
    expect(saved(pasted)).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'x y' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'z' }] }]);
  });
});

describe('inline code', () => {
  it('backticks around words make it, and what is typed after is not in it', () => {
    const editor = open({ code: true });
    type(editor, 'Settu `example.is` í reitinn ');
    expect(saved(editor)).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'Settu ' }, { type: 'text', text: 'example.is', marks: [{ type: 'code' }] }, { type: 'text', text: ' í reitinn ' }] }]);
  });
  it('an address in code is not made a link, typed or pasted', () => {
    const editor = open({ code: true });
    editor.view.pasteHTML('<p>á <code>example.is</code> og visir.is</p>');
    expect(JSON.stringify(saved(editor))).toContain('{"type":"text","text":"example.is","marks":[{"type":"code"}]}');
    expect(JSON.stringify(saved(editor))).toContain('https://visir.is/');
  });
  it('takes the place of bold and italic, and stands on a link', () => {
    const editor = open({ code: true }, '<p><strong><em>a</em></strong><a href="https://x.is/">b</a></p>');
    editor.chain().selectAll().toggleMark('code').run();
    expect(saved(editor)[0]!.content).toEqual([{ type: 'text', text: 'a', marks: [{ type: 'code' }] }, { type: 'text', text: 'b', marks: [{ type: 'link', attrs: { href: 'https://x.is/' } }, { type: 'code' }] }]);
    editor.chain().selectAll().toggleBold().run();
    expect(JSON.stringify(saved(editor))).not.toContain('bold');
  });
});

describe('the keys in a table', () => {
  const three = () => open(ALL, html([['a', 'b'], ['c', 'd']]));
  it('Tab and Shift+Tab go from cell to cell; Tab in the last makes a row', () => {
    const editor = three();
    caretIn(editor, 0);
    expect(press(editor, 'Tab')).toBe(true);
    expect(caretCell(editor)).toBe('b');
    press(editor, 'Tab');
    press(editor, 'Tab', { shiftKey: true });
    expect(caretCell(editor)).toBe('b');
    caretIn(editor, 3);
    press(editor, 'Tab');
    expect(cells(saved(editor)[0])).toEqual([['a', 'b'], ['c', 'd'], ['', '']]);
    caretIn(editor, 0);
    // Out of the table, to the control before it.
    expect(press(editor, 'Tab', { shiftKey: true })).toBe(false);
  });
  it('Enter goes down, and out of the last row', () => {
    const editor = three();
    caretIn(editor, 1);
    press(editor, 'Enter');
    expect(caretCell(editor)).toBe('d');
    press(editor, 'Enter');
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    type(editor, 'eftir');
    expect(saved(editor).map(textOf)).toEqual(['abcd', 'eftir']);
  });
  it('a line break is not put in a cell, and nothing is joined at its edges', () => {
    const editor = three();
    caretIn(editor, 2);
    for (const [key, init] of [['Enter', { shiftKey: true }], ['Enter', { ctrlKey: true }], ['Backspace', {}]] as const) expect(press(editor, key, init)).toBe(true);
    editor.commands.setTextSelection(editor.state.selection.from + 1);
    expect(press(editor, 'Delete')).toBe(true);
    expect(cells(saved(editor)[0])).toEqual([['a', 'b'], ['c', 'd']]);
  });
  it('Shift and the arrows take the next cell, and at the edge keep those that are selected', () => {
    const editor = three();
    const at: number[] = [];
    editor.state.doc.descendants((node, pos) => void (node.type.name === 'tableCell' && at.push(pos)));
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, at[2]!, at[2]!)));
    const count = () => (editor.state.selection as CellSelection).ranges.length;
    expect(press(editor, 'ArrowRight', { shiftKey: true })).toBe(true);
    expect(count()).toBe(2);
    for (const key of ['ArrowRight', 'ArrowDown']) expect(press(editor, key, { shiftKey: true })).toBe(true);
    expect(count()).toBe(2);
    expect(press(editor, 'ArrowUp', { shiftKey: true })).toBe(true);
    expect(count()).toBe(4);
  });
  it('words selected from one cell into another are whole cells, and deleting them empties those alone', () => {
    const editor = three();
    caretIn(editor, 0);
    const from = editor.state.selection.from;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, from + 8)));
    expect(editor.state.selection).toBeInstanceOf(CellSelection);
    press(editor, 'Backspace');
    expect(cells(saved(editor)[0]).flat().filter((c) => c !== '').length).toBeLessThan(4);
    expect(cells(saved(editor)[0]).map((r) => r.length)).toEqual([2, 2]);
  });
});

describe('pasting', () => {
  it('a table into the middle of a paragraph divides it', () => {
    const editor = open(ALL, '<p>abcd</p>');
    editor.commands.setTextSelection(3);
    editor.view.pasteHTML(html([['1', '2']]));
    expect(saved(editor).map((b) => [b.type, textOf(b)])).toEqual([['paragraph', 'ab'], ['table', '12'], ['paragraph', 'cd']]);
  });
  it('a table into an empty paragraph takes its place', () => {
    const editor = open(ALL);
    editor.view.pasteHTML(`<p>á undan</p>${html([['1', '2']])}<p>á eftir</p>`);
    expect(saved(editor).map((b) => [b.type, textOf(b)])).toEqual([['paragraph', 'á undan'], ['table', '12'], ['paragraph', 'á eftir']]);
  });
  it.each([['<ul><li><p>a</p></li><li><p>b</p></li></ul>'], ['<blockquote><p>a</p><p>b</p></blockquote>']])('a table into %s goes after it', (list) => {
    const editor = open(ALL, list);
    editor.commands.setTextSelection(4);
    editor.view.pasteHTML(html([['1', '2']]));
    expect(saved(editor).slice(0, 2).map((b) => textOf(b))).toEqual(['ab', '12']);
  });
  it('copied cells go into the cells from the caret on, and the table grows for them', () => {
    const editor = open(ALL, html([['a', 'b'], ['c', 'd']]));
    caretIn(editor, 3);
    editor.view.pasteHTML(html([['1', '2'], ['3', '4']]));
    expect(cells(saved(editor)[0])).toEqual([['a', 'b', ''], ['c', '1', '2'], ['', '3', '4']]);
  });
  it('several paragraphs into a cell are one line, with their marks', () => {
    const editor = open(ALL, html([['a', 'b']]));
    caretIn(editor, 0);
    editor.view.pasteHTML('<p>x <strong>y</strong></p><ul><li><p>z<br>w</p></li></ul>');
    expect(cells(saved(editor)[0])).toEqual([['x y z wa', 'b']]);
    expect(JSON.stringify(saved(editor))).toContain('bold');
  });
  it('an address pasted into a cell is linked, as anywhere else', () => {
    const editor = open(ALL, html([['', 'b']]));
    caretIn(editor, 0);
    editor.view.pasteText('www.visir.is');
    expect(JSON.stringify(saved(editor))).toContain('https://www.visir.is/');
  });
  it.each([
    ['too many columns', [Array.from({ length: RICH_TEXT_TABLE_MAX_COLUMNS + 1 }, () => 'x')]],
    ['too many rows', Array.from({ length: RICH_TEXT_TABLE_MAX_ROWS + 1 }, () => ['x'])],
  ])('a table with %s is refused whole, with words', (_name, rows) => {
    const onSays = vi.fn();
    const editor = open({ ...ALL, onSays }, '<p>a</p>');
    editor.view.pasteHTML(html(rows));
    expect(onSays).toHaveBeenCalledWith('tooLarge');
    expect(saved(editor).map(textOf)).toEqual(['a']);
  });
  it('so is one that would make the table it is pasted into too large', () => {
    const onSays = vi.fn();
    const editor = open({ ...ALL, onSays }, html([Array.from({ length: RICH_TEXT_TABLE_MAX_COLUMNS }, (_, i) => String(i))]));
    caretIn(editor, 11);
    editor.view.pasteHTML(html([['x', 'y']]));
    expect(onSays).toHaveBeenCalledWith('tooLarge');
    expect(cells(saved(editor)[0])[0]!.at(-1)).toBe('11');
  });
});

/** Selects the cells from the nth to the mth. */
const selectCells = (editor: Editor, n: number, m: number) => {
  const at: number[] = [];
  editor.state.doc.descendants((node, pos) => void (node.type.name === 'tableCell' && at.push(pos)));
  editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, at[n]!, at[m]!)));
};
const grid = (rows: number, columns: number) => Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_cell, c) => String(r * columns + c + 1)));

describe('copied cells into selected cells', () => {
  it('go in whole from the top left, whatever the selection’s size, and the table grows', () => {
    const onSays = vi.fn();
    const editor = open({ ...ALL, onSays }, html([['', ''], ['', '']]));
    selectCells(editor, 3, 2);
    editor.view.pasteHTML(html(grid(3, 3)));
    expect(cells(saved(editor)[0])).toEqual([['', '', ''], ['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']]);
    expect(onSays).not.toHaveBeenCalled();
  });
  it('words of cells that were not selected are said to have given way', () => {
    const onSays = vi.fn();
    const editor = open({ ...ALL, onSays }, html([['a', 'b'], ['c', 'd']]));
    selectCells(editor, 0, 0);
    editor.view.pasteHTML(html([['1', '2']]));
    expect(cells(saved(editor)[0])).toEqual([['1', '2'], ['c', 'd']]);
    expect(onSays.mock.calls).toEqual([['replaced']]);
  });
  it('over the bounds nothing is put in, and it is said', () => {
    const onSays = vi.fn();
    const editor = open({ ...ALL, onSays }, html([['a', 'b']]));
    selectCells(editor, 0, 1);
    editor.view.pasteHTML(html(grid(100, 1).concat([['x']])));
    expect(onSays.mock.calls).toEqual([['tooLarge']]);
    expect(cells(saved(editor)[0])).toEqual([['a', 'b']]);
  });
});

describe('a drop on a cell', () => {
  const two = [['a', 'b'], ['c', 'd']];
  const drop = (editor: Editor, n: number, content: string, move = false) => {
    let at = 0;
    let seen = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'tableCell' && ++seen === n) at = pos + 1;
    });
    const spy = vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: at, inside: -1 });
    const event = new MouseEvent('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['text/html'], files: [], getData: (type: string) => (type === 'text/html' ? content : '') } });
    if (move) editor.view.dragging = { slice: editor.state.selection.content(), move: true } as never;
    editor.view.dom.dispatchEvent(event);
    spy.mockRestore();
  };
  it.each([
    ['a list', '<ul><li>one</li><li>two</li></ul>', 'one twoa'],
    ['a quote', '<blockquote><p>one</p><p>two</p></blockquote>', 'one twoa'],
    ['a paragraph with a line break', '<p>one<br>two</p>', 'one twoa'],
    ['two paragraphs', '<p>one</p><p>two</p>', 'one twoa'],
  ])('%s is one line in it, and the table is whole', (_name, content, first) => {
    const editor = open(ALL, html(two));
    drop(editor, 0, content);
    expect(saved(editor).filter((b) => b.type !== 'paragraph')).toHaveLength(1);
    expect(cells(saved(editor)[0])).toEqual([[first, 'b'], ['c', 'd']]);
  });
  it('cells go in as pasted ones do', () => {
    const onSays = vi.fn();
    const editor = open({ ...ALL, onSays }, html([['a', 'b'], ['', '']]));
    drop(editor, 2, html([['1', '2', '3']]));
    expect(cells(saved(editor)[0])).toEqual([['a', 'b', ''], ['1', '2', '3']]);
    expect(onSays).not.toHaveBeenCalled();
  });
  it('a list moved there from the same text leaves its place', () => {
    const editor = open(ALL, `${html(two)}<ul><li>one</li><li>two</li></ul>`);
    const { doc } = editor.state;
    const list = doc.firstChild!.nodeSize;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(doc, list + 3, doc.child(1).nodeSize + list - 3)));
    drop(editor, 3, '', true);
    expect(cells(saved(editor)[0])).toEqual([['a', 'b'], ['c', 'one twod']]);
    expect(saved(editor).slice(1).map(textOf).join('')).toBe('');
  });
  it('moved cells leave theirs empty, and a selection that holds a part of a table does not move', () => {
    const editor = open(ALL, `${html([['a', 'b'], ['', '']])}<p>x</p>`);
    selectCells(editor, 0, 1);
    drop(editor, 2, '', true);
    expect(cells(saved(editor)[0])).toEqual([['', ''], ['a', 'b']]);
    const before = JSON.stringify(saved(editor));
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.doc.firstChild!.nodeSize - 4, editor.state.doc.firstChild!.nodeSize + 2)));
    drop(editor, 0, '', true);
    expect(JSON.stringify(saved(editor))).toBe(before);
  });
  it('a component goes beside the table', () => {
    const source = open(ALL, { type: 'doc', content: [{ type: 'component', attrs: { name: 'map' } }, { type: 'paragraph' }] });
    source.view.dispatch(source.state.tr.setSelection(NodeSelection.create(source.state.doc, 0)));
    const editor = open(ALL, `${html(two)}<p></p>`);
    drop(editor, 0, source.view.serializeForClipboard(source.state.selection.content()).dom.innerHTML);
    expect(saved(editor).map((b) => b.type).filter((t) => t !== 'paragraph').sort()).toEqual(['component', 'table']);
    expect(cells(saved(editor).find((b) => b.type === 'table'))).toEqual(two);
  });
});

it('a table with a caption pasted into a cell, or blocks with one among them, go after the table, whole', () => {
  const captioned = `<table><caption>Heiti</caption><tbody><tr><td>1</td><td>2</td></tr></tbody></table>`;
  for (const content of [captioned, `<p>á undan</p>${html([['1', '2']])}`]) {
    const editor = open(ALL, html([['a', 'b']]));
    caretIn(editor, 0);
    editor.view.pasteHTML(content);
    expect(cells(saved(editor)[0])).toEqual([['a', 'b']]);
    expect(saved(editor).filter((b) => b.type === 'table').map(cells)).toEqual([[['a', 'b']], [['1', '2']]]);
  }
});

describe('several lines of code', () => {
  it('pasted from a block of code are lines of inline code, and save', () => {
    const editor = open({ code: true });
    editor.view.pasteHTML('<pre><code>npm install\nnpm test</code></pre>');
    const code = (text: string) => ({ type: 'text', text, marks: [{ type: 'code' }] });
    expect(saved(editor)).toEqual([{ type: 'paragraph', content: [code('npm install'), { type: 'hardBreak' }, code('npm test')] }]);
  });
  it('„Kóði“ over words with a line break between them saves', () => {
    const editor = open({ code: true }, '<p>a<br>b</p>');
    editor.chain().selectAll().toggleMark('code').run();
    expect(saved(editor)[0]!.content).toEqual([{ type: 'text', text: 'a', marks: [{ type: 'code' }] }, { type: 'hardBreak' }, { type: 'text', text: 'b', marks: [{ type: 'code' }] }]);
  });
});

describe('a component', () => {
  const withOne = { type: 'doc', content: [{ type: 'component', attrs: { name: 'chart', choice: 'bars' } }, { type: 'paragraph' }] };
  /** What a copy of the component puts on the clipboard. */
  const copied = (editor: Editor): string => {
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)));
    return editor.view.serializeForClipboard(editor.state.selection.content()).dom.innerHTML;
  };
  it('is kept by a copy and a paste in the editor', () => {
    const html = copied(open(ALL, withOne));
    const editor = open(ALL, '<p>a</p>');
    editor.view.pasteHTML(html);
    expect(saved(editor).filter((b) => b.type === 'component')).toEqual([{ type: 'component', attrs: { name: 'chart', choice: 'bars' } }]);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
  });
  it('is never made by HTML from outside, or in a field that does not declare it', () => {
    const inside = copied(open(ALL, withOne));
    expect(inside).toContain(COMPONENT_KEY);
    const outside = open(ALL);
    for (const html of ['<div data-rt-component="chart">x</div>', '<div data-rt-component="chart" data-key="">x</div>', inside.replace(COMPONENT_KEY, 'guess')]) outside.view.pasteHTML(html);
    const other = open({ ...ALL, components: ['map'] });
    other.view.pasteHTML(inside);
    for (const editor of [outside, other]) expect(JSON.stringify(saved(editor))).not.toContain('component');
  });
});

it('no number of rows or columns is passed, whatever asks for it', () => {
  const editor = open(ALL, html([['a']]));
  caretIn(editor, 0);
  const run = (command: typeof addRowAfter) => command(editor.state, editor.view.dispatch);
  for (let i = 0; i < RICH_TEXT_TABLE_MAX_ROWS + 5; i += 1) run(addRowAfter);
  for (let i = 0; i < RICH_TEXT_TABLE_MAX_COLUMNS + 5; i += 1) run(addColumnAfter);
  const grid = cells(saved(editor)[0]);
  expect([grid.length, grid[0]!.length]).toEqual([RICH_TEXT_TABLE_MAX_ROWS, RICH_TEXT_TABLE_MAX_COLUMNS]);
});

// (c) and (d) over what the editor can produce: random documents, and random work on them.
it('whatever is done in the editor, what it would save is in the format', { timeout: 60_000 }, () => {
  let tables = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    const r = random(seed);
    const editor = open({ ...ALL, components: ['chart', 'map'] }, generateDoc(r, { extras: true }));
    const at = () => r.int(editor.state.doc.content.size + 1);
    const words = () => editor.state.doc.resolve(at());
    const other = generateDoc(r, { extras: true });
    const log: string[] = [];
    const acts: Record<string, () => unknown> = {
      select: () => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(words(), words()))),
      selectNode: () => {
        const pos = at();
        if (editor.state.doc.nodeAt(pos)?.type.name === 'component') editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)));
      },
      delete: () => editor.commands.deleteSelection(),
      type: () => type(editor, r.pick(['a', ' ', '`b`', '- ', '# ', '> '])),
      enter: () => press(editor, 'Enter'),
      backspace: () => press(editor, 'Backspace'),
      tab: () => press(editor, 'Tab'),
      row: () => addRowAfter(editor.state, editor.view.dispatch),
      column: () => addColumnAfter(editor.state, editor.view.dispatch),
      noRow: () => deleteRow(editor.state, editor.view.dispatch),
      noColumn: () => deleteColumn(editor.state, editor.view.dispatch),
      bold: () => editor.commands.toggleBold(),
      code: () => editor.commands.toggleMark('code'),
      list: () => editor.commands.toggleBulletList(),
      heading: () => editor.commands.toggleHeading({ level: 2 }),
      quote: () => editor.commands.toggleBlockquote(),
      replace: () => {
        const doc = editor.schema.nodeFromJSON(other);
        const [a, b] = [r.int(doc.content.size + 1), r.int(doc.content.size + 1)].sort((x, y) => x - y) as [number, number];
        const [from, to] = [at(), at()].sort((x, y) => x - y) as [number, number];
        editor.view.dispatch(editor.state.tr.replaceRange(from, to, doc.slice(a, b)));
      },
      paste: () => {
        const doc = editor.schema.nodeFromJSON(other);
        // What can be selected is what can be copied.
        const copy = TextSelection.between(doc.resolve(r.int(doc.content.size + 1)), doc.resolve(r.int(doc.content.size + 1))).content();
        if (copy.size === 0) return;
        try {
          editor.view.pasteHTML(editor.view.serializeForClipboard(copy).dom.innerHTML);
        } catch (error) {
          // ProseMirror itself fails on some copies cut inside nested lists, in every field, and changes nothing.
          if (/"(table|component)"/.test(JSON.stringify(copy.toJSON()))) throw error;
        }
      },
      insert: () => {
        const { tr } = editor.state;
        if (insertBlocks(tr, Fragment.from(editor.schema.nodes.component!.create({ name: 'map' }))) !== null) editor.view.dispatch(tr);
      },
      undo: () => editor.commands.undo(),
      slice: () => editor.view.dispatch(editor.state.tr.replaceSelection(Slice.empty)),
    };
    for (let step = 0; step < 25; step += 1) {
      const name = r.pick(Object.keys(acts));
      log.push(name);
      try {
        acts[name]!();
        editor.state.doc.check();
      } catch (error) {
        throw new Error(`seed ${seed}: ${log.join(', ')}`, { cause: error });
      }
      const json = richTextJSON(editor);
      const parsed = richTextDocSchema.safeParse(json);
      if (!parsed.success) throw new Error(`seed ${seed}: ${log.join(', ')}: ${JSON.stringify(parsed.error.issues).slice(0, 300)} ${JSON.stringify(json).slice(0, 1200)}`);
      editor.state.doc.forEach((node) => {
        if (node.type.name !== 'table') return;
        tables += 1;
        expect(TableMap.get(node).problems, `seed ${seed}: ${log.join(', ')}`).toBeNull();
      });
    }
    editor.destroy();
  }
  expect(tables).toBeGreaterThan(200);
});
