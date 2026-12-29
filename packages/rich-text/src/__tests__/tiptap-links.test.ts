import { Editor, generateJSON } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { richTextDocSchema } from '../doc-schema.ts';
import { addressHref, isAllowedUri, richTextExtensions } from '../tiptap.ts';

// Links by paste and by typing (WR-01). Tiptap's own `autolink` and `linkOnPaste` stay off: as they
// are in the installed version they would break four things, each pinned below.
//   1. They ask `isAllowedUri` about the bare match (`www.x.is`), which the href rule refuses.
//   2. Link's `inclusive()` follows `autolink`, so typing after any link would extend it.
//   3. The paste handler calls `setMark`, which merges attributes: an address pasted over an entry
//      or a file link would leave two targets, which the schema refuses.
//   4. The paste rule's `find()` has no default protocol, so a bare address gets `http://`.

globalThis.ClipboardEvent ??= class extends Event {
  clipboardData = null;
} as unknown as typeof ClipboardEvent;

const E = '11111111-1111-4111-8111-111111111111';
const F = '33333333-3333-4333-8333-333333333333';
const entry = { entry: { _ref: E, _kind: 'entry' } };
const file = { asset: { _ref: F, _kind: 'asset' } };

type Mark = { type: string; attrs?: Record<string, unknown> };
type Text = { type: string; text?: string; marks?: Mark[] };

const text = (value: string, attrs?: Record<string, unknown>): Text => ({ type: 'text', text: value, ...(attrs ? { marks: [{ type: 'link', attrs }] } : {}) });
const doc = (...inline: Text[]) => ({ type: 'doc', content: [{ type: 'paragraph', content: inline }] });

function editorWith(content: unknown): Editor {
  return new Editor({ extensions: richTextExtensions(), content: content as never, element: document.createElement('div') });
}

/** The first paragraph's text nodes, each with its link's attributes as stored (unset ones left out), or null. */
function runs(editor: Editor): [string, Record<string, unknown> | null][] {
  const parsed = richTextDocSchema.safeParse(editor.getJSON());
  expect(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues)).toBe(true);
  const stored = JSON.parse(JSON.stringify(parsed.data)) as { content: { content?: Text[] }[] };
  return (stored.content[0]!.content ?? []).map((node) => [node.text ?? '', node.marks?.find((mark) => mark.type === 'link')?.attrs ?? null]);
}

/** Types as a keyboard does: one character at a time, at the caret, with the marks the caret has. */
function type(editor: Editor, typed: string): void {
  for (const character of typed) editor.view.dispatch(editor.state.tr.insertText(character));
}

/** Enter. */
const enter = (editor: Editor) => editor.commands.splitBlock();

/** A paste as a browser delivers it: the event, with what the clipboard holds (jsdom has no ClipboardEvent to construct). */
function paste(editor: Editor, data: { html?: string; plain: string }): void {
  const held: Record<string, string> = { 'text/plain': data.plain, ...(data.html === undefined ? {} : { 'text/html': data.html }) };
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { types: Object.keys(held), getData: (kind: string) => held[kind] ?? '' } });
  editor.view.dom.dispatchEvent(event);
}

describe('addressHref: what a typed or pasted text is the address of', () => {
  it.each([
    ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
    ['HTTPS://Example.com', 'https://example.com/'],
    ['http://x.is', 'http://x.is/'],
    ['www.x.is', 'https://www.x.is/'],
    ['x.is', 'https://x.is/'],
    ['x.is/verk/a', 'https://x.is/verk/a'],
    ['a@b.is', 'mailto:a@b.is'],
    ['mailto:a@b.is', 'mailto:a@b.is'],
    // A host with letters beyond a to z, or an ending in capitals, when it is written as an address.
    ['www.þjóðskrá.is', 'https://www.xn--jskr-8na0gua0g.is/'],
    ['https://þjóðskrá.is/a', 'https://xn--jskr-8na0gua0g.is/a'],
    ['WWW.X.IS', 'https://www.x.is/'],
    ['Visir.is', 'https://visir.is/'],
  ])('%s is %s', (typed, href) => {
    expect(addressHref(typed)).toBe(href);
  });

  it.each([
    'https://labak.is@evil.com/x', // credentials (decision 32)
    'ftp://x.is',
    'javascript:alert(1)',
    'localhost',
    '192.168.1.1',
    't.d.',
    'o.s.frv.',
    'orð',
    'skjal.pdf',
    'sjá www.x.is',
    'www.x.is og',
    '/verk/x',
    '',
    // A sentence's full stop with no space after it: „það.Er“ would be a host, „Það er satt.Is…“ too.
    'það.Er',
    'satt.Is',
    'x.IS',
    'þjóðskrá.is',
    'jón@þjóð.is',
    'a@b.Is',
  ])('%j is no address', (typed) => {
    expect(addressHref(typed)).toBeNull();
  });
});

// In running text an address is guessed at, so the guess is careful („það.Er“ is words). An address
// written on purpose, into the link control, is taken as the link rule takes it.
describe('addressHref of an address written on purpose', () => {
  it.each([
    ['þjóðskrá.is', 'https://xn--jskr-8na0gua0g.is/'],
    ['X.IS', 'https://x.is/'],
    ['x.Is/verk', 'https://x.is/verk'],
    ['a@b.Is', 'mailto:a@b.Is'],
    ['www.x.is', 'https://www.x.is/'],
    ['x.is', 'https://x.is/'],
  ])('%s is %s', (written, href) => {
    expect(addressHref(written, { deliberate: true })).toBe(href);
  });

  it.each(['þjóðskrá.is', 'X.IS', 'x.Is/verk', 'a@b.Is'])('%s is still no address where it is guessed at', (written) => {
    expect(addressHref(written)).toBeNull();
  });

  it.each(['https://labak.is@evil.com/x', 'ftp://x.is', 'javascript:alert(1)', 'localhost', '192.168.1.1', 'orð', 'tvö orð', 'x.is og', 'skjal.pdf', ''])('%j is refused on purpose too', (written) => {
    expect(addressHref(written, { deliberate: true })).toBeNull();
  });
});

describe('condition 1: the normalised href is what is checked, and parsing and rendering accept no more than before', () => {
  it.each([
    ['www.x.is', 'https://www.x.is/'],
    ['x.is', 'https://x.is/'],
    ['a@b.is', 'mailto:a@b.is'],
    ['https://example.com/a', 'https://example.com/a'],
  ])('typing %s and a space links it', (typed, href) => {
    const editor = editorWith('<p></p>');
    type(editor, `Sjá ${typed} `);
    expect(runs(editor)).toEqual([['Sjá ', null], [typed, { href }], [' ', null]]);
    editor.destroy();
  });

  it('pasting them links them too', () => {
    for (const [pasted, href] of [['www.x.is', 'https://www.x.is/'], ['x.is', 'https://x.is/'], ['a@b.is', 'mailto:a@b.is']] as const) {
      const editor = editorWith('<p></p>');
      editor.view.pasteText(pasted);
      expect(runs(editor)).toEqual([[pasted, { href }]]);
      editor.destroy();
    }
  });

  it('isAllowedUri still refuses the bare forms, so a parsed or set link is held to the href rule as before', () => {
    for (const bare of ['www.x.is', 'x.is', 'a@b.is']) {
      expect(isAllowedUri(bare)).toBe(false);
      const json = generateJSON(`<p><a href="${bare}">t</a></p>`, richTextExtensions());
      expect(JSON.stringify(json)).not.toContain('"link"');
    }
    const editor = editorWith('<p>orð</p>');
    editor.commands.selectAll();
    expect(editor.commands.setLink({ href: 'www.x.is' })).toBe(false);
    expect(runs(editor)).toEqual([['orð', null]]);
    editor.destroy();
  });

  it.each(['https://labak.is@evil.com/x', 'ftp://x.is/a', 'localhost', '192.168.1.1', 't.d.', 'skjal.pdf', 'example.com1'])('typing %s links nothing', (typed) => {
    const editor = editorWith('<p></p>');
    type(editor, `${typed} `);
    expect(runs(editor)).toEqual([[`${typed} `, null]]);
    editor.destroy();
  });

  it('pasting an address that the href rule refuses links nothing', () => {
    const editor = editorWith('<p></p>');
    editor.view.pasteText('https://labak.is@evil.com/x');
    expect(runs(editor)).toEqual([['https://labak.is@evil.com/x', null]]);
    editor.destroy();
  });

  it('a typed address at the end of a sentence, in brackets or in quotes is linked without what surrounds it', () => {
    for (const [typed, linked] of [['www.x.is.', 'www.x.is'], ['(www.x.is)', 'www.x.is'], ['„x.is“,', 'x.is']] as const) {
      const editor = editorWith('<p></p>');
      type(editor, `${typed} `);
      const [before, after] = typed.split(linked) as [string, string];
      expect(runs(editor)).toEqual([...(before ? [[before, null]] : []), [linked, { href: `https://${linked}/` }], [`${after} `, null]]);
      editor.destroy();
    }
  });

  it('Enter after a typed address links it as a space does', () => {
    const editor = editorWith('<p></p>');
    type(editor, 'www.x.is');
    enter(editor);
    expect(runs(editor)).toEqual([['www.x.is', { href: 'https://www.x.is/' }]]);
    editor.destroy();
  });

  it('nothing is linked until the address is ended', () => {
    const editor = editorWith('<p></p>');
    type(editor, 'www.x.is');
    expect(runs(editor)).toEqual([['www.x.is', null]]);
    type(editor, ' ');
    expect(runs(editor)).toEqual([['www.x.is', { href: 'https://www.x.is/' }], [' ', null]]);
    editor.destroy();
  });

  it.each(['það.Er ', 'Þetta er satt.Is það ', 'þjóðskrá.is ', 'a@b.Is '])('a full stop with no space after it makes no link: %j', (typed) => {
    const editor = editorWith('<p></p>');
    type(editor, typed);
    expect(runs(editor)).toEqual([[typed, null]]);
    editor.destroy();
  });

  describe('undo and redo', () => {
    afterEach(() => vi.useRealTimers());
    /** Typing that pauses between its parts, so each part is a step of its own for undo (the history joins what is typed within half a second). */
    function typeInSteps(editor: Editor, ...parts: string[]): void {
      for (const part of parts) {
        type(editor, part);
        vi.advanceTimersByTime(2_000);
      }
    }

    it('undo takes the link and the space that made it together, and leaves the address as it was typed; redo brings both back', () => {
      vi.useFakeTimers();
      const editor = editorWith('<p></p>');
      typeInSteps(editor, 'Sjá ', 'www.x.is', ' ');
      const linked = [['Sjá ', null], ['www.x.is', { href: 'https://www.x.is/' }], [' ', null]];
      expect(runs(editor)).toEqual(linked);
      editor.commands.undo();
      expect(runs(editor)).toEqual([['Sjá www.x.is', null]]);
      editor.commands.redo();
      expect(runs(editor)).toEqual(linked);
      // And back again: the address is there, and no link.
      editor.commands.undo();
      expect(runs(editor)).toEqual([['Sjá www.x.is', null]]);
      editor.commands.undo();
      expect(runs(editor)).toEqual([['Sjá ', null]]);
      editor.destroy();
    });

    it('typed in one go, one undo takes the address with its link, as it takes any words just typed', () => {
      const editor = editorWith('<p>Sjá</p>');
      editor.commands.setTextSelection(4);
      type(editor, ' www.x.is ');
      expect(runs(editor)).toEqual([['Sjá ', null], ['www.x.is', { href: 'https://www.x.is/' }], [' ', null]]);
      editor.commands.undo();
      expect(runs(editor)).toEqual([['Sjá', null]]);
      editor.destroy();
    });

    it('an ended address that undo or redo brings back unlinked stays unlinked', () => {
      vi.useFakeTimers();
      // The address is ended by a space and has no link (taken off, or loaded so).
      const editor = editorWith('<p>www.x.is og meira</p>');
      vi.advanceTimersByTime(2_000);
      // Deleted with the space after it, then brought back: the change ends in a space after an address.
      editor.commands.deleteRange({ from: 1, to: 10 });
      expect(runs(editor)).toEqual([['og meira', null]]);
      vi.advanceTimersByTime(2_000);
      editor.commands.undo();
      expect(runs(editor)).toEqual([['www.x.is og meira', null]]);
      editor.commands.redo();
      expect(runs(editor)).toEqual([['og meira', null]]);
      editor.commands.undo();
      expect(runs(editor)).toEqual([['www.x.is og meira', null]]);
      editor.destroy();
    });

    it('a link that undo brings back is the link it was, whatever it led to', () => {
      vi.useFakeTimers();
      const editor = editorWith(doc(text('x.is', entry), text(' og meira')));
      vi.advanceTimersByTime(2_000);
      editor.commands.deleteRange({ from: 1, to: 6 });
      vi.advanceTimersByTime(2_000);
      editor.commands.undo();
      expect(runs(editor)).toEqual([['x.is', entry], [' og meira', null]]);
      editor.destroy();
    });
  });

  it('a link taken off a typed address stays off while the rest of the line is edited', () => {
    const editor = editorWith('<p></p>');
    type(editor, 'www.x.is og');
    editor.chain().setTextSelection(3).unsetLink().run();
    expect(runs(editor)).toEqual([['www.x.is og', null]]);
    editor.commands.setTextSelection(12);
    type(editor, ' meira ');
    expect(runs(editor)).toEqual([['www.x.is og meira ', null]]);
    editor.destroy();
  });
});

describe('condition 2: links are not inclusive', () => {
  it('the mark is declared so, whatever Tiptap derives from its autolink option', () => {
    const editor = editorWith('<p></p>');
    expect(editor.schema.marks.link!.spec.inclusive).toBe(false);
    editor.destroy();
  });

  it.each([
    ['an address link', { href: 'https://a.is/' }],
    ['an entry link', entry],
    ['a file link', file],
  ])('typing after %s does not extend it', (_name, attrs) => {
    const editor = editorWith(doc(text('tengill', attrs)));
    editor.commands.setTextSelection(8);
    type(editor, ' og meira');
    expect(runs(editor)).toEqual([['tengill', attrs], [' og meira', null]]);
    editor.destroy();
  });

  it.each([
    ['an entry link', entry],
    ['a file link', file],
  ])('an address typed right after %s leaves it as it was', (_name, attrs) => {
    const editor = editorWith(doc(text('sjá', attrs)));
    editor.commands.setTextSelection(4);
    type(editor, 'www.x.is ');
    // One word with the link before it: the address is not linked over a link that is there.
    expect(runs(editor)).toEqual([['sjá', attrs], ['www.x.is ', null]]);
    editor.destroy();
  });

  it('typing after a link that was just typed or pasted is plain text', () => {
    const editor = editorWith('<p></p>');
    editor.view.pasteText('https://example.com/a');
    type(editor, 'b');
    expect(runs(editor)).toEqual([['https://example.com/a', { href: 'https://example.com/a' }], ['b', null]]);
    editor.destroy();
  });
});

describe('condition 3: an address pasted over a selection goes through setLink, so a link has one target', () => {
  it("Tiptap's own paste handler and autolink are not installed", () => {
    const editor = editorWith('<p></p>');
    const keys = editor.state.plugins.map((plugin) => (plugin as unknown as { key: string }).key);
    expect(keys.filter((key) => key.startsWith('handlePasteLink') || key.startsWith('autolink'))).toEqual([]);
    expect(keys.some((key) => key.startsWith('hubPasteLink'))).toBe(true);
    expect(keys.some((key) => key.startsWith('hubTypedLink'))).toBe(true);
    editor.destroy();
  });

  it('links the selected words and leaves the text as it was', () => {
    const editor = editorWith('<p>orð hér</p>');
    editor.commands.setTextSelection({ from: 1, to: 4 });
    editor.view.pasteText('https://example.com/a');
    expect(runs(editor)).toEqual([['orð', { href: 'https://example.com/a' }], [' hér', null]]);
    editor.destroy();
  });

  it('with everything selected (⌘A) too', () => {
    const editor = editorWith('<p>orð hér</p>');
    editor.commands.selectAll();
    editor.view.pasteText('www.x.is');
    expect(runs(editor)).toEqual([['orð hér', { href: 'https://www.x.is/' }]]);
    editor.destroy();
  });

  it.each([
    ['an address link', { href: 'https://old.example/' }],
    ['an entry link', entry],
    ['a file link', file],
  ])('over %s the link leads to the address and nothing else', (_name, attrs) => {
    const editor = editorWith(doc(text('lesa meira', attrs), text(' hér')));
    editor.commands.setTextSelection({ from: 1, to: 11 });
    editor.view.pasteText('https://example.com/a');
    // `runs` parses with the schema, which refuses a link with two targets.
    expect(runs(editor)).toEqual([['lesa meira', { href: 'https://example.com/a' }], [' hér', null]]);
    const stored = JSON.stringify(richTextDocSchema.parse(editor.getJSON()));
    expect(stored).not.toContain(E);
    expect(stored).not.toContain(F);
    editor.destroy();
  });

  it.each([
    ['an entry link', entry],
    ['a file link', file],
  ])('over a part of %s only that part changes', (_name, attrs) => {
    const editor = editorWith(doc(text('lesa meira', attrs)));
    editor.commands.setTextSelection({ from: 1, to: 5 });
    editor.view.pasteText('x.is');
    expect(runs(editor)).toEqual([['lesa', { href: 'https://x.is/' }], [' meira', attrs]]);
    editor.destroy();
  });

  it('a copied link pasted over selected words links them to the address it had, not to its words', () => {
    for (const before of [undefined, entry, file, { href: 'https://old.example/' }]) {
      const editor = editorWith(doc(text('Lestu '), text('greinina', before), text(' hér')));
      editor.commands.setTextSelection({ from: 7, to: 15 });
      paste(editor, { html: '<a href="https://visir.is/g/2026123/grein">visir.is</a>', plain: 'visir.is' });
      expect(runs(editor)).toEqual([['Lestu ', null], ['greinina', { href: 'https://visir.is/g/2026123/grein' }], [' hér', null]]);
      editor.destroy();
    }
  });

  it('copied words that are an address and had no link of their own link the selection to that address', () => {
    const editor = editorWith('<p>orð hér</p>');
    editor.commands.setTextSelection({ from: 1, to: 4 });
    paste(editor, { html: '<meta charset="utf-8"><span>www.x.is</span>', plain: 'www.x.is' });
    expect(runs(editor)).toEqual([['orð', { href: 'https://www.x.is/' }], [' hér', null]]);
    editor.destroy();
  });

  it('a copied link on only a part of its words is an ordinary paste: the words come in with the link they had', () => {
    const editor = editorWith('<p>orð hér</p>');
    editor.commands.setTextSelection({ from: 1, to: 4 });
    paste(editor, { html: 'x<a href="https://a.is/b">.i</a>s', plain: 'x.is' });
    expect(runs(editor)).toEqual([['x', null], ['.i', { href: 'https://a.is/b' }], ['s hér', null]]);
    editor.destroy();
  });

  it('a copied link whose address the link rule refuses comes in as words, as it does with nothing selected', () => {
    const editor = editorWith('<p>orð hér</p>');
    editor.commands.setTextSelection({ from: 1, to: 4 });
    paste(editor, { html: '<a href="ftp://x.is/a">orðið</a>', plain: 'orðið' });
    expect(runs(editor)).toEqual([['orðið hér', null]]);
    editor.destroy();
  });

  it('plain text pasted over words inside a link does not take that link for its own: the pasted address is the target', () => {
    // ProseMirror gives pasted plain text the marks at the selection's start; that is no link of the clipboard's.
    const editor = editorWith(doc(text('lesa meira hér', { href: 'https://old.example/' })));
    editor.commands.setTextSelection({ from: 6, to: 11 });
    paste(editor, { plain: 'www.x.is' });
    expect(runs(editor)).toEqual([['lesa ', { href: 'https://old.example/' }], ['meira', { href: 'https://www.x.is/' }], [' hér', { href: 'https://old.example/' }]]);
    editor.destroy();
  });

  // ⇧⌘V: the clipboard holds a copied link, and it is pasted as plain text. The pasted words then carry
  // the marks of the selection's start, which are no link of the clipboard's.
  describe('pasted as plain text (⇧⌘V) from a clipboard that also holds HTML', () => {
    const key = (editor: Editor, type: 'keydown' | 'keyup', init: KeyboardEventInit) => editor.view.dom.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }));
    const copied = { html: '<a href="https://visir.is/g/2026123/grein">www.x.is</a>', plain: 'www.x.is' };

    it('over words inside an address link, the pasted address is the target, not the link the words had', () => {
      const editor = editorWith(doc(text('lesa meira hér', { href: 'https://old.example/' })));
      editor.commands.setTextSelection({ from: 6, to: 11 });
      key(editor, 'keydown', { key: 'Shift', keyCode: 16, shiftKey: true });
      key(editor, 'keydown', { key: 'V', keyCode: 86, shiftKey: true, metaKey: true });
      paste(editor, copied);
      expect(runs(editor)).toEqual([['lesa ', { href: 'https://old.example/' }], ['meira', { href: 'https://www.x.is/' }], [' hér', { href: 'https://old.example/' }]]);
      editor.destroy();
    });

    it('with nothing selected inside an address link, the pasted address is a link of itself', () => {
      const editor = editorWith(doc(text('lesa meira', { href: 'https://old.example/' })));
      editor.commands.setTextSelection(6);
      key(editor, 'keydown', { key: 'Shift', keyCode: 16, shiftKey: true });
      key(editor, 'keydown', { key: 'V', keyCode: 86, shiftKey: true, metaKey: true });
      paste(editor, copied);
      expect(runs(editor)).toEqual([['lesa ', { href: 'https://old.example/' }], ['www.x.is', { href: 'https://www.x.is/' }], ['meira', { href: 'https://old.example/' }]]);
      editor.destroy();
    });

    it('once Shift is let go, a paste is an ordinary one again: the copied link gives its own address', () => {
      const editor = editorWith(doc(text('lesa meira hér', { href: 'https://old.example/' })));
      editor.commands.setTextSelection({ from: 6, to: 11 });
      key(editor, 'keydown', { key: 'Shift', keyCode: 16, shiftKey: true });
      key(editor, 'keyup', { key: 'Shift', keyCode: 16 });
      key(editor, 'keydown', { key: 'v', keyCode: 86, metaKey: true });
      paste(editor, copied);
      expect(runs(editor)).toEqual([['lesa ', { href: 'https://old.example/' }], ['meira', { href: 'https://visir.is/g/2026123/grein' }], [' hér', { href: 'https://old.example/' }]]);
      editor.destroy();
    });

    it('Shift+Insert is an ordinary paste, as the editor itself takes it', () => {
      const editor = editorWith('<p>orð hér</p>');
      editor.commands.setTextSelection({ from: 1, to: 4 });
      key(editor, 'keydown', { key: 'Insert', keyCode: 45, shiftKey: true });
      paste(editor, copied);
      expect(runs(editor)).toEqual([['orð', { href: 'https://visir.is/g/2026123/grein' }], [' hér', null]]);
      editor.destroy();
    });
  });

  // A Shift let go outside the text (⇧Tab away) never reaches its keyup. As ProseMirror does, the
  // next press of the pointer says again whether Shift is held, and a drop is never „as plain text“.
  describe('a Shift key whose release the text never saw', () => {
    const article = 'https://visir.is/g/2026123/grein';
    const copied = { html: `<a href="${article}">visir.is</a>`, plain: 'visir.is' };
    const shiftDown = (editor: Editor) => editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', keyCode: 16, shiftKey: true, bubbles: true, cancelable: true }));
    /** A press of the pointer in the text. jsdom lays nothing out, so no position is found for it. */
    const press = (editor: Editor) => {
      editor.view.posAtCoords = () => null;
      editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      editor.view.dom.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    };
    /** A drop at a position, as a browser delivers it, from outside the text. */
    const drop = (editor: Editor, at: number) => {
      editor.view.posAtCoords = () => ({ pos: at, inside: -1 });
      const held: Record<string, string> = { 'text/plain': copied.plain, 'text/html': copied.html };
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { types: Object.keys(held), files: [], getData: (kind: string) => held[kind] ?? '' } });
      editor.view.dom.dispatchEvent(event);
    };

    it('a press without it, then a paste over selected words: the copied link keeps its address', () => {
      const editor = editorWith('<p>orð hér</p>');
      shiftDown(editor);
      press(editor);
      editor.commands.setTextSelection({ from: 1, to: 4 });
      paste(editor, copied);
      expect(runs(editor)).toEqual([['orð', { href: article }], [' hér', null]]);
      editor.destroy();
    });

    it('and a paste with nothing selected', () => {
      const editor = editorWith('<p></p>');
      shiftDown(editor);
      press(editor);
      paste(editor, copied);
      expect(runs(editor)).toEqual([['visir.is', { href: article }]]);
      editor.destroy();
    });

    it('a dropped copied link keeps its address, Shift held or not', () => {
      const editor = editorWith('<p></p>');
      shiftDown(editor);
      drop(editor, 1);
      expect(runs(editor)).toEqual([['visir.is', { href: article }]]);
      editor.destroy();
    });
  });

  it("what Tiptap's handler would have done: setMark keeps the old target beside the new", () => {
    const editor = editorWith(doc(text('lesa meira', entry)));
    editor.commands.selectAll();
    editor.commands.setMark('link', { href: 'https://example.com/a' });
    expect(richTextDocSchema.safeParse(editor.getJSON()).success).toBe(false);
    editor.destroy();
  });

  it('anything but one address replaces the selection, as a paste does', () => {
    const editor = editorWith('<p>orð hér</p>');
    editor.commands.setTextSelection({ from: 1, to: 4 });
    editor.view.pasteText('sjá https://example.com/a');
    expect(runs(editor)).toEqual([['sjá ', null], ['https://example.com/a', { href: 'https://example.com/a' }], [' hér', null]]);
    editor.destroy();
  });

  it('an address pasted over an address replaces it: the words never say one address and lead to another', () => {
    const editor = editorWith(doc(text('https://old.example/a', { href: 'https://old.example/a' }), text(' hér')));
    editor.commands.setTextSelection({ from: 1, to: 22 });
    editor.view.pasteText('https://new.example/b');
    expect(runs(editor)).toEqual([['https://new.example/b', { href: 'https://new.example/b' }], [' hér', null]]);
    editor.destroy();
  });

  it('an address pasted over a selected image replaces it, as before', () => {
    const editor = editorWith({ type: 'doc', content: [{ type: 'paragraph', content: [text('a')] }, { type: 'image', attrs: { asset: file.asset, alt: '' } }] });
    editor.commands.setNodeSelection(3);
    editor.view.pasteText('https://example.com/a');
    const stored = JSON.stringify(editor.getJSON());
    expect(stored).not.toContain('"image"');
    expect(stored).toContain('"href":"https://example.com/a"');
    expect(richTextDocSchema.safeParse(editor.getJSON()).success).toBe(true);
    editor.destroy();
  });
});

describe('condition 4: a bare address gets https', () => {
  it('pasted with no selection, it becomes a link of itself', () => {
    const editor = editorWith('<p></p>');
    editor.view.pasteText('www.x.is');
    expect(runs(editor)).toEqual([['www.x.is', { href: 'https://www.x.is/' }]]);
    editor.destroy();
  });

  it('inside a pasted sentence too, and an address with http keeps it', () => {
    const editor = editorWith('<p></p>');
    editor.view.pasteText('sjá x.is og http://y.is/a');
    expect(runs(editor)).toEqual([['sjá ', null], ['x.is', { href: 'https://x.is/' }], [' og ', null], ['http://y.is/a', { href: 'http://y.is/a' }]]);
    editor.destroy();
  });

  it('typed, it gets https as well', () => {
    const editor = editorWith('<p></p>');
    type(editor, 'x.is ');
    expect(runs(editor)[0]).toEqual(['x.is', { href: 'https://x.is/' }]);
    editor.destroy();
  });
});

describe('a paste with no selection', () => {
  it('an address pasted with its scheme is a link of itself, as it was before', () => {
    const editor = editorWith('<p></p>');
    editor.view.pasteText('https://example.com/a');
    expect(runs(editor)).toEqual([['https://example.com/a', { href: 'https://example.com/a' }]]);
    editor.destroy();
  });

  it('a copied link keeps its own address when its words are an address too', () => {
    const editor = editorWith('<p></p>');
    paste(editor, { html: '<p>Lestu á <a href="https://visir.is/g/2026">visir.is</a> og <a href="https://b.is/grein?x=1">https://b.is</a></p>', plain: 'Lestu á visir.is og https://b.is' });
    expect(runs(editor)).toEqual([['Lestu á ', null], ['visir.is', { href: 'https://visir.is/g/2026' }], [' og ', null], ['https://b.is', { href: 'https://b.is/grein?x=1' }]]);
    editor.destroy();
  });

  it('an address in copied words that had no link becomes one', () => {
    const editor = editorWith('<p></p>');
    paste(editor, { html: '<p>Sjá <b>x.is</b></p>', plain: 'Sjá x.is' });
    expect(runs(editor).map(([words, link]) => [words, link])).toEqual([['Sjá ', null], ['x.is', { href: 'https://x.is/' }]]);
    editor.destroy();
  });

  it('pasted as an event with plain text only, as from an address bar, it is a link of itself', () => {
    const editor = editorWith('<p></p>');
    paste(editor, { plain: 'www.x.is' });
    expect(runs(editor)).toEqual([['www.x.is', { href: 'https://www.x.is/' }]]);
    editor.destroy();
  });

  it.each([
    ['an entry link', entry],
    ['a file link', file],
  ])('in the middle of %s the address is a link of itself, and each part has one target', (_name, attrs) => {
    const editor = editorWith(doc(text('lesa meira', attrs)));
    editor.commands.setTextSelection(6);
    editor.view.pasteText('x.is');
    expect(runs(editor)).toEqual([['lesa ', attrs], ['x.is', { href: 'https://x.is/' }], ['meira', attrs]]);
    editor.destroy();
  });

  it('in the middle of an address link too: the pasted address never takes the link it was pasted into', () => {
    for (const viaEvent of [false, true]) {
      const editor = editorWith(doc(text('lesa meira', { href: 'https://old.example/' })));
      editor.commands.setTextSelection(6);
      if (viaEvent) paste(editor, { plain: 'x.is' });
      else editor.view.pasteText('x.is');
      expect(runs(editor)).toEqual([['lesa ', { href: 'https://old.example/' }], ['x.is', { href: 'https://x.is/' }], ['meira', { href: 'https://old.example/' }]]);
      editor.destroy();
    }
  });
});

describe('entry and file targets are never read from pasted HTML', () => {
  it('a passage copied in the editor comes back without its entry or file link', () => {
    const editor = editorWith(doc(text('færsla', entry), text(' og '), text('skjal', file), text(' og '), text('slóð', { href: 'https://a.is/' })));
    const html = editor.getHTML();
    editor.commands.clearContent();
    editor.view.pasteHTML(html);
    expect(runs(editor)).toEqual([['færsla og skjal og ', null], ['slóð', { href: 'https://a.is/' }]]);
    editor.destroy();
  });
});
