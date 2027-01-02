// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { random, type Random } from '../../../../../packages/rich-text/src/__tests__/generate.ts';

// Rule (e) of docs/plans/rich-text-options.md: the editor never drops silently what an editor typed or
// pasted. Random pastes and drops, from outside and from another text, into a caret, a selection, a
// cell and selected cells, in a field with each set of options: every word that went in, and every word
// that stood outside what was selected, is in the text afterwards, or a notice says what was left out.
vi.mock('@/app/(editor)/t/[tenant]/asset-actions', () => ({}));
vi.mock('@/editor/media/preview-loader', () => ({ loadAssetPreview: vi.fn() }));
vi.mock('@/lib/supabase/browser', () => ({ createBrowserEditorClient: () => ({}) }));

const { RichTextField } = await import('../form/fields/RichTextField');
const { EditorTenantProvider } = await import('../form/tenant-context');
const { richTextDocSchema } = await import('@litljomi/rich-text');
const { richTextJSON } = await import('@litljomi/rich-text/editor');
const { CellSelection } = await import('@tiptap/pm/tables');
const { NodeSelection, TextSelection } = await import('@tiptap/pm/state');
type Editor = import('@tiptap/react').Editor;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ClipboardEvent ??= class extends Event {
  clipboardData = null;
} as unknown as typeof ClipboardEvent;
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();

const OPTIONS: Record<string, object> = {
  none: {},
  code: { code: true },
  tables: { tables: true },
  components: { components: [{ name: 'map', label: 'Kort' }] },
  all: { code: true, tables: true, components: [{ name: 'map', label: 'Kort' }] },
};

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

const open = async (options: object, value: unknown): Promise<Editor> => {
  await act(async () => root.render(null));
  await act(async () => root.render(<EditorTenantProvider value={{ id: '00000000-0000-4000-8000-0000000000f1', slug: 'acme' }}><RichTextField id="field-x" label="Reitur" required={false} {...options} value={value} onChange={() => {}} /></EditorTenantProvider>));
  return (container.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
};
const note = () => container.querySelector('[data-testid="field-x-paste-note"]')?.textContent ?? null;
const wordsIn = (value: unknown): string[] => JSON.stringify(value).match(/[\u4e00-\u9fff]/g) ?? [];
/** The words a reader of the HTML sees: not what ProseMirror keeps in its attribute. */
const wordsInHtml = (html: string): string[] => wordsIn(new DOMParser().parseFromString(html, 'text/html').body.textContent);

async function paste(editor: Editor, html: string) {
  const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { types: ['text/html'], files: [], getData: (type: string) => (type === 'text/html' ? html : '') } });
  await act(async () => void editor.view.dom.dispatchEvent(event));
}
/** A drop at `pos`. `inside`: what is selected is moved there, as a drag in the text does. */
async function drop(editor: Editor, pos: number, html: string, inside = false) {
  const { view } = editor;
  vi.spyOn(view, 'posAtCoords').mockReturnValue({ pos, inside: -1 });
  const event = new MouseEvent('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types: ['text/html'], files: [], getData: (type: string) => (type === 'text/html' ? html : '') } });
  await act(async () => {
    if (inside) view.dragging = { slice: view.state.selection.content(), move: true } as never;
    view.dom.dispatchEvent(event);
  });
  vi.restoreAllMocks();
}

// ---- What goes in ---------------------------------------------------------------------------------

/** Words nobody else has, each one letter, so that none can be divided and each can be looked for. */
const maker = () => {
  let n = 0x4e00;
  return () => String.fromCodePoint((n += 1));
};
/** `captions`: a field without tables leaves a table's caption out, and says so for a paste alone: so since before these options. */
function outsideHtml(r: Random, word: () => string, captions: boolean): string {
  const inline = (): string => r.pick([() => word(), () => `<b>${word()}</b> ${word()}`, () => `${word()}<br>${word()}`, () => `<code>${word()}</code>`, () => `<a href="https://x.is/">${word()}</a>`, () => `<i>${word()}<br>${word()}</i>`])();
  const cell = (): string => {
    const span = `${r.chance(0.15) ? ' colspan="2"' : ''}${r.chance(0.15) ? ' rowspan="2"' : ''}`;
    const tag = r.chance(0.2) ? 'th' : 'td';
    return `<${tag}${span}>${r.pick([() => inline(), () => inline(), () => `<p>${inline()}</p><p>${inline()}</p>`, () => `<ul><li>${inline()}</li><li>${inline()}</li></ul>`, () => '', () => `<table><tr><td>${word()}</td></tr></table>`])()}</${tag}>`;
  };
  const row = (columns: number): string => (r.chance(0.1) ? '<tr></tr>' : `<tr${r.chance(0.1) ? ' style="display:none"' : ''}>${Array.from({ length: columns }, cell).join('')}</tr>`);
  const table = (): string => {
    const columns = r.chance(0.06) ? 13 : 1 + r.int(4);
    return `<table>${captions && r.chance(0.3) ? `<caption>${word()}</caption>` : ''}${Array.from({ length: 1 + r.int(4) }, () => row(columns)).join('')}</table>`;
  };
  const block = (): string =>
    r.pick([
      () => `<p>${inline()}</p>`,
      () => `<h2>${inline()}</h2>`,
      () => `<ul><li>${inline()}</li><li><p>${inline()}</p><ol><li>${inline()}</li></ol></li></ul>`,
      () => `<blockquote><p>${inline()}</p><p>${inline()}</p></blockquote>`,
      () => `<pre><code>${word()}\n  ${word()}</code></pre>`,
      table,
      table,
    ])();
  return Array.from({ length: 1 + r.int(3) }, block).join('');
}

const para = (...words: string[]) => ({ type: 'paragraph', content: [{ type: 'text', text: words.join(' ') }] });
const cellOf = (word: string | null) => (word === null ? { type: 'tableCell' } : { type: 'tableCell', content: [{ type: 'text', text: word }] });
const tableOf = (word: () => string, r: Random) => {
  const columns = 1 + r.int(3);
  return { type: 'table', attrs: { caption: word(), headingRow: r.chance(0.5), headingColumn: false }, content: Array.from({ length: 1 + r.int(3) }, () => ({ type: 'tableRow', content: Array.from({ length: columns }, () => cellOf(r.chance(0.8) ? word() : null)) })) };
};
const listOf = (word: () => string) => ({ type: 'bulletList', content: [{ type: 'listItem', content: [para(word(), word())] }, { type: 'listItem', content: [para(word())] }] });
const COMPONENT = { type: 'component', attrs: { name: 'map' } };
/** A text to work in, or to copy from, with what the field takes. */
function textFor(r: Random, word: () => string, options: { tables?: boolean; components?: unknown }) {
  const more = [...(options.tables ? [() => tableOf(word, r), () => tableOf(word, r)] : []), ...(options.components ? [() => COMPONENT] : [])];
  const blocks = Array.from({ length: 2 + r.int(3) }, () => r.pick<() => object>([() => para(word(), word()), () => listOf(word), ...more])());
  return { type: 'doc', content: [...blocks, para(word())] };
}

/** Selects at random: a caret, a stretch, whole cells or a block. */
function select(editor: Editor, r: Random) {
  const { doc, tr } = editor.state;
  const at = () => doc.resolve(r.int(doc.content.size + 1));
  const cells: number[] = [];
  const atoms: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'tableCell') cells.push(pos);
    if (node.type.name === 'component') atoms.push(pos);
  });
  const how = r.int(5);
  if (how === 0 && atoms.length > 0) return editor.view.dispatch(tr.setSelection(NodeSelection.create(doc, r.pick(atoms))));
  if (how <= 2 && cells.length > 0) {
    const anchor = r.pick(cells);
    const same = cells.filter((pos) => doc.resolve(pos).before(1) === doc.resolve(anchor).before(1));
    return editor.view.dispatch(tr.setSelection(how === 1 ? CellSelection.create(doc, anchor, r.pick(same)) : TextSelection.near(doc.resolve(anchor + 1))));
  }
  const $a = at();
  return editor.view.dispatch(tr.setSelection(r.chance(0.5) ? TextSelection.near($a) : TextSelection.between($a, at())));
}
const selectedWords = (editor: Editor): string[] => wordsIn(editor.state.selection.content().toJSON());

describe.each(Object.keys(OPTIONS))('a field with %s', (name) => {
  const options = OPTIONS[name] as { tables?: boolean; components?: unknown };
  it('keeps every word of a paste or a drop, or says what it left out', { timeout: 120_000 }, async () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 60; seed += 1) {
      const r = random(seed * 7919);
      const word = maker();
      // What goes in: HTML from outside, or a copy made in a text of the same kind.
      let html = outsideHtml(r, word, options.tables === true);
      if (r.chance(0.4)) {
        const other = await open(options, textFor(r, word, options));
        await act(async () => select(other, r));
        const copy = other.state.selection.content();
        if (copy.size > 0) html = other.view.serializeForClipboard(copy).dom.innerHTML;
      }
      const editor = await open(options, textFor(r, word, options));
      await act(async () => select(editor, r));
      const went = new Set(wordsInHtml(html));
      const stood = new Set(wordsIn(editor.getJSON()));
      const how = r.int(3);
      const pos = r.int(editor.state.doc.content.size + 1);
      if (how === 0) {
        for (const replaced of selectedWords(editor)) stood.delete(replaced);
        await paste(editor, html);
      } else if (how === 1) await drop(editor, pos, html);
      else {
        went.clear();
        await drop(editor, pos, '', true);
      }
      const json = editor.getJSON();
      const after = wordsIn(json);
      const lost = [...went, ...stood].filter((w) => !after.includes(w));
      // A word that is there twice is a table torn in two: each part has its caption.
      const twice = after.filter((w, i) => after.indexOf(w) !== i);
      const issues = richTextDocSchema.safeParse(richTextJSON(editor)).error?.issues ?? [];
      if ((note() === null && lost.length > 0) || twice.length > 0 || issues.length > 0) {
        failures.push(`seed ${seed}, ${['paste', 'drop', 'move'][how]}: lost ${lost.join()} twice ${twice.join()} ${JSON.stringify(issues).slice(0, 200)}\n  in: ${html.slice(0, 500)}\n  out: ${JSON.stringify(json).replace(/"(type|content|attrs)":/g, '').slice(0, 900)}`);
      }
      editor.state.doc.check();
    }
    expect(failures.length, failures.slice(0, 3).join('\n\n')).toBe(0);
  });
});
