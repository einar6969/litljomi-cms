// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { normalizePastedHtml } from '../form/paste';

// `data-pm-slice` is ProseMirror's own word on what stood around a copy, and any page can write it: no
// component, table or image comes of it in any field (security review of decision 122.4, Minor 2).
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({}));
vi.mock('@/editor/media/preview-loader', () => ({ loadAssetPreview: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));
const { RichTextField } = await import('../form/fields/RichTextField');
const { EditorTenantProvider } = await import('../form/tenant-context');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ClipboardEvent ??= class extends Event {
  clipboardData = null;
} as unknown as typeof ClipboardEvent;
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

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

const COMPONENTS = [{ name: 'chart', label: 'Línurit' }];
const ASSET = { _ref: '22222222-2222-4222-8222-222222222222', _kind: 'asset' };
const CONTEXTS = {
  component: ['component', { name: 'chart' }],
  'component in a table': ['table', { caption: 'x' }, 'component', { name: 'chart' }],
  table: ['table', { caption: 'x', headingRow: true }, 'tableRow', null, 'tableCell', { colspan: 9 }],
  image: ['image', { asset: ASSET, alt: 'x' }],
  'component between two others, out of turn,': ['blockquote', 'component', 'listItem'],
  'image in a list': ['bulletList', null, 'listItem', null, 'image', { asset: ASSET, alt: 'x' }],
};
const FIELDS = { all: { code: true, tables: true, images: true, components: COMPONENTS }, components: { components: COMPONENTS }, tables: { tables: true }, none: {} };
const cases = Object.keys(FIELDS).flatMap((field) => Object.keys(CONTEXTS).flatMap((context) => ['paste', 'drop'].map((how) => [how, context, field] as const)));

type Editor = import('@tiptap/react').Editor;
/** A field with these options and one paragraph, and what it gave to be saved last. */
async function openField(options: string): Promise<{ editor: Editor; onChange: ReturnType<typeof vi.fn> }> {
  const onChange = vi.fn();
  await act(async () => root.render(<EditorTenantProvider value={{ id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' }}><RichTextField id="field-x" label="R" required={false} {...FIELDS[options as keyof typeof FIELDS]} value={{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'fyrir' }] }, { type: 'paragraph' }] }} onChange={onChange} /></EditorTenantProvider>));
  return { editor: (container.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor, onChange };
}
/** Pastes or drops HTML in the empty paragraph at the end, or wherever the text ends now. */
async function bring(editor: Editor, how: string, html: string) {
  const end = editor.state.doc.content.size - 1;
  const event = how === 'paste' ? new ClipboardEvent('paste', { bubbles: true, cancelable: true }) : new MouseEvent('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, how === 'paste' ? 'clipboardData' : 'dataTransfer', { value: { types: ['text/html'], files: [], getData: (type: string) => (type === 'text/html' ? html : '') } });
  const at = vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: end, inside: 0 });
  await act(async () => {
    editor.commands.setTextSelection(end);
    editor.view.dom.dispatchEvent(event);
  });
  at.mockRestore();
}

it.each(cases)('a %s that names a %s around its words, in a field with %s, gives the words alone', async (how, context, options) => {
  const { editor } = await openField(options);
  for (const open of ['0 0', '1 1', '2 2 -1']) await bring(editor, how, `<p data-pm-slice='${open} ${JSON.stringify(CONTEXTS[context as keyof typeof CONTEXTS])}'>orð</p>`);
  const json = JSON.stringify(editor.getJSON());
  expect(json).not.toMatch(/"type":"(component|table|tableRow|tableCell|image)"/);
  expect(json.match(/orð/g)).toHaveLength(3);
});

const LIST = (attrs: unknown) => `<p data-pm-slice='2 2 ${JSON.stringify(['orderedList', attrs, 'listItem', { extra: 1 }])}'>orð</p>`;
const lists = (json: { content?: { type?: string; attrs?: object }[] }) => (json.content ?? []).filter((node) => node.type === 'orderedList').map((node) => node.attrs);
const ways = Object.keys(FIELDS).flatMap((field) => ['paste', 'drop'].map((how) => [how, field] as const));

it.each(ways)('a %s in a field with %s: what is said of the list around its words is only what the format takes', async (how, options) => {
  for (const attrs of [{ start: -5, type: 'a' }, { start: 'x' }, { start: 0 }, { start: 1.5 }, { start: 1e300 }, { start: null }, { type: 'i' }, { extra: 1 }, [3], 'x', 7]) {
    const { editor, onChange } = await openField(options);
    await bring(editor, how, LIST(attrs));
    expect(editor.getText()).toContain('orð');
    for (const list of lists(editor.getJSON())) expect(list).toEqual({ start: 1, type: null });
    // It was saved: a text the format refuses never reaches the form.
    expect(JSON.stringify(onChange.mock.lastCall?.[0]), JSON.stringify(attrs)).toContain('orð');
    await act(async () => root.render(null));
  }
});

it.each(ways)('a %s in a field with %s: an honest start is kept', async (how, options) => {
  // ProseMirror's own word on a copy, and a list as any page has it.
  for (const html of [LIST({ start: 3, type: null }).replace('{"extra":1}', 'null').replace('2 2', '0 0'), '<ol start="3"><li><p>orð</p></li><li><p>annað</p></li></ol>']) {
    const { editor, onChange } = await openField(options);
    await bring(editor, how, html);
    expect(lists(editor.getJSON())).toEqual([{ start: 3, type: null }]);
    expect(JSON.stringify(onChange.mock.lastCall?.[0])).toContain('"start":3');
    await act(async () => root.render(null));
  }
});

it('what the editor writes itself is left as it is, and what cannot be read is taken off', () => {
  const of = (value: string) => normalizePastedHtml(`<p data-pm-slice='${value}'>a</p>`).html;
  for (const own of ['0 0 []', '1 1 []', '1 1 ["bulletList",null,"listItem",null]', '2 2 -2 ["blockquote",null,"orderedList",{"start":3}]']) expect(normalizePastedHtml(of(own)).html).toContain(own.replaceAll('"', '&quot;'));
  // The list's `type` is always null in the editor, which is what it is when nothing is said of it.
  expect(of('1 1 ["orderedList",{"start":3,"type":null}]')).toContain('[&quot;orderedList&quot;,{&quot;start&quot;:3}]');
  expect(of('1 1 {"a":1}')).toBe('<p data-pm-slice="1 1 []">a</p>');
  expect(of('x')).toBe('<p>a</p>');
});
