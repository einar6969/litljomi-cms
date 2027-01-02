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
  'image in a list': ['bulletList', null, 'listItem', null, 'image', { asset: ASSET, alt: 'x' }],
};
const FIELDS = { all: { code: true, tables: true, images: true, components: COMPONENTS }, components: { components: COMPONENTS }, tables: { tables: true }, none: {} };
const cases = Object.keys(FIELDS).flatMap((field) => Object.keys(CONTEXTS).flatMap((context) => ['paste', 'drop'].map((how) => [how, context, field] as const)));

it.each(cases)('a %s that names a %s around its words, in a field with %s, gives the words alone', async (how, context, options) => {
  await act(async () => root.render(<EditorTenantProvider value={{ id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' }}><RichTextField id="field-x" label="R" required={false} {...FIELDS[options as keyof typeof FIELDS]} value={{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'fyrir' }] }] }} onChange={() => {}} /></EditorTenantProvider>));
  const { editor } = container.querySelector('.ProseMirror') as HTMLElement & { editor: import('@tiptap/react').Editor };
  for (const open of ['0 0', '1 1', '2 2 -1']) {
    const html = `<p data-pm-slice='${open} ${JSON.stringify(CONTEXTS[context as keyof typeof CONTEXTS])}'>orð</p>`;
    const event = how === 'paste' ? new ClipboardEvent('paste', { bubbles: true, cancelable: true }) : new MouseEvent('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, how === 'paste' ? 'clipboardData' : 'dataTransfer', { value: { types: ['text/html'], files: [], getData: (type: string) => (type === 'text/html' ? html : '') } });
    vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: editor.state.doc.content.size - 1, inside: 0 });
    await act(async () => void editor.view.dom.dispatchEvent(event));
    vi.restoreAllMocks();
  }
  const json = JSON.stringify(editor.getJSON());
  expect(json).not.toMatch(/"type":"(component|table|tableRow|tableCell|image)"/);
  expect(json.match(/orð/g)).toHaveLength(3);
});

it('what the editor writes itself is left as it is, and what cannot be read is taken off', () => {
  const of = (value: string) => normalizePastedHtml(`<p data-pm-slice='${value}'>a</p>`).html;
  for (const own of ['0 0 []', '1 1 []', '1 1 ["bulletList",null,"listItem",null]', '2 2 -2 ["blockquote",null,"orderedList",{"start":3,"type":null}]']) expect(normalizePastedHtml(of(own)).html).toContain(own.replaceAll('"', '&quot;'));
  expect(of('1 1 {"a":1}')).toBe('<p data-pm-slice="1 1 []">a</p>');
  expect(of('x')).toBe('<p>a</p>');
});
