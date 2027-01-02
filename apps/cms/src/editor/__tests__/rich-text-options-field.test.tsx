// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/i18n/is';

// The rich-text field's controls for inline code, tables and components (decision 122.4), and that a
// field with none of them is the field it was.
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({}));
vi.mock('@/editor/media/preview-loader', () => ({ loadAssetPreview: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));

const { RichTextField } = await import('../form/fields/RichTextField');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { richTextDocSchema } = await import('@litljomi/rich-text');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ClipboardEvent ??= class extends Event {
  clipboardData = null;
} as unknown as typeof ClipboardEvent;
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

const r = t.editor.richText;
const TODAY = [r.bold, r.italic, r.heading2, r.heading3, r.bulletList, r.orderedList, r.blockquote, r.hardBreak, r.link];
const COMPONENTS = [{ name: 'map', label: 'Kort af svæðinu' }, { name: 'chart', label: 'Verðþróun', choices: [{ value: 'bars', label: 'Súlur' }, { value: 'line', label: 'Lína' }] }];
const ALL = { code: true, tables: true, components: COMPONENTS };

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const render = async (element: ReactElement) => act(async () => root.render(<EditorTenantProvider value={{ id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' }}>{element}</EditorTenantProvider>));
const field = { id: 'field-x', label: 'Reitur', required: false };
const editorOf = () => (container.querySelector('.ProseMirror') as HTMLElement & { editor: import('@tiptap/react').Editor }).editor;
const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === text || b.textContent === text)!;
const click = async (text: string) => act(async () => button(text).click());
const toolbar = () => [...container.querySelectorAll('[role="toolbar"] .rt-group button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);
const saved = (onChange: ReturnType<typeof vi.fn>) => {
  const parsed = richTextDocSchema.safeParse(onChange.mock.lastCall?.[0]);
  expect(parsed.error?.issues ?? []).toEqual([]);
  return parsed.data!.content;
};
const open = async (value: unknown, options: object = ALL) => {
  const onChange = vi.fn();
  await render(<RichTextField {...field} {...options} value={value} onChange={onChange} />);
  return onChange;
};
const setInput = async (input: HTMLInputElement | HTMLSelectElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input) as object, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...content: unknown[]) => ({ type: 'doc', content });
const emptyRow = { type: 'tableRow', content: [{ type: 'tableCell' }, { type: 'tableCell' }, { type: 'tableCell' }] };
const caption = () => container.querySelector<HTMLInputElement>('#field-x-table-caption')!;

describe('the toolbar', () => {
  it('has a control for an option only where the field has it', async () => {
    await open(doc(para('a')), {});
    expect(toolbar()).toEqual(TODAY);
    expect(container.querySelector('button:disabled')).toBeNull();
    await open(doc(para('a')), { code: true });
    expect(toolbar()).toEqual([...TODAY.slice(0, 2), r.code, ...TODAY.slice(2)]);
  });
  it('has all three in a field with them', async () => {
    await open(doc(para('a')));
    expect(toolbar()).toEqual([...TODAY.slice(0, 2), r.code, ...TODAY.slice(2), r.table, r.component]);
  });
  it('a field without them pastes a table as paragraphs, with the same words as before', async () => {
    const onChange = await open(doc(para('a')), {});
    await act(async () => void editorOf().view.pasteHTML('<table><tr><td>x</td><td><code>y</code></td></tr></table>'));
    expect(saved(onChange)).toEqual([para('x'), para('ya')]);
    expect(container.querySelector('[data-testid="field-x-paste-note"]')!.textContent).toBe(r.droppedTables);
  });
});

describe('a table', () => {
  it('goes in with headings in its first row, and is saved before anything is written in it', async () => {
    const onChange = await open(undefined);
    await click(r.table);
    expect(saved(onChange)[0]).toEqual({ type: 'table', attrs: { caption: '', headingRow: true, headingColumn: false }, content: [emptyRow, emptyRow, emptyRow] });
    // The caret is in it: its controls are there, and what can't be in a cell is not to be had.
    expect(container.querySelector('[data-testid="field-x-table"]')!.getAttribute('aria-label')).toBe(r.table);
    for (const name of [r.heading2, r.bulletList, r.blockquote, r.hardBreak, r.table]) expect(button(name).disabled).toBe(true);
    for (const name of [r.bold, r.code, r.link]) expect(button(name).disabled).toBe(false);
  });
  it('its caption, headings, rows and columns', async () => {
    const onChange = await open(undefined);
    await click(r.table);
    expect(container.textContent).toContain(r.tableCaptionHelp);
    await setInput(caption(), 'Verðskrá');
    expect(container.textContent).not.toContain(r.tableCaptionHelp);
    await click(r.headingRow);
    await click(r.headingColumn);
    expect(button(r.headingRow).getAttribute('aria-pressed')).toBe('false');
    expect(button(r.headingColumn).getAttribute('aria-pressed')).toBe('true');
    await click(r.addColumn);
    for (const _ of [1, 2, 3]) await click(r.removeRow);
    const table = saved(onChange)[0] as { attrs: object; content: { content: unknown[] }[] };
    expect(table.attrs).toEqual({ caption: 'Verðskrá', headingRow: false, headingColumn: true });
    // The last row stays: it is the table that is removed.
    expect(table.content.map((row) => row.content.length)).toEqual([4]);
    expect(button(r.removeRow).disabled).toBe(true);
  });
  it('full, it says so', async () => {
    await open(doc({ type: 'table', attrs: { caption: 'x', headingRow: false, headingColumn: false }, content: [{ type: 'tableRow', content: Array.from({ length: 12 }, () => ({ type: 'tableCell' })) }] }));
    await act(async () => void editorOf().commands.setTextSelection(3));
    expect(button(r.addColumn).disabled).toBe(true);
    expect(button(r.addRow).disabled).toBe(false);
    expect(container.textContent).toContain('12 dálkar og 100 línur');
  });
  it('is removed, and comes back whole', async () => {
    const onChange = await open(doc(para('a')));
    await click(r.table);
    await setInput(caption(), 'Verð');
    const before = saved(onChange);
    await click(r.removeTable);
    expect(saved(onChange).some((b) => b.type === 'table')).toBe(false);
    expect(container.querySelector('[data-testid="undo-line"]')!.textContent).toContain(r.table);
    await click(t.editor.list.undo);
    expect(saved(onChange)).toEqual(before);
  });
  it('a pasted table that is too large is refused in words, and the text is as it was', async () => {
    const onChange = await open(doc(para('a')));
    await act(async () => void editorOf().view.pasteHTML(`<table><tr>${'<td>x</td>'.repeat(13)}</tr></table>`));
    expect(container.querySelector('[data-testid="field-x-paste-note"]')!.textContent).toBe(r.tableTooLarge.replace('{columns}', '12').replace('{rows}', '100'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('a component', () => {
  const chart = { type: 'component', attrs: { name: 'chart', choice: 'bars' } };
  const card = () => container.querySelector<HTMLElement>('.rt-comp')!;
  it('is a card with its label and its choices, which are a control', async () => {
    const onChange = await open(doc(chart, para('a')));
    expect(card().getAttribute('aria-label')).toBe(`${r.component}: Verðþróun`);
    const select = card().querySelector('select')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Súlur', 'Lína']);
    await setInput(select, 'line');
    expect(saved(onChange)[0]).toEqual({ type: 'component', attrs: { name: 'chart', choice: 'line' } });
  });
  it('one without choices has none, and one the module no longer has says so', async () => {
    await open(doc({ type: 'component', attrs: { name: 'map' } }, para('a')));
    expect(card().querySelector('select')).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(container);
    await open(doc({ type: 'component', attrs: { name: 'gone' } }, para('a')));
    expect(card().textContent).toContain(r.componentUnknown);
  });
  it('is removed by its control, and comes back', async () => {
    const onChange = await open(doc(chart, para('a')));
    await act(async () => void editorOf().commands.setNodeSelection(0));
    await click(r.removeComponent);
    expect(saved(onChange)).toEqual([para('a')]);
    await click(t.editor.list.undo);
    expect(saved(onChange)).toEqual([chart, para('a')]);
  });
});

it.each([
  ['code', doc({ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type: 'code' }] }] })],
  ['a table', doc({ type: 'table', attrs: { caption: '', headingRow: false, headingColumn: false }, content: [emptyRow] })],
  ['a component', doc({ type: 'component', attrs: { name: 'map' } })],
])('a stored text with %s is not opened by a field without the option, which would drop it', async (_name, value) => {
  const onChange = await open(value, {});
  expect(container.textContent).toContain(r.unreadable);
  expect(container.querySelector('.ProseMirror')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});
