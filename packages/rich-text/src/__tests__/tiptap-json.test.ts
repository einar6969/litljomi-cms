import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import { richTextDocSchema } from '../index.ts';
import { richTextExtensions, richTextJSON } from '../tiptap.ts';
import { generateDoc, random } from './generate.ts';

// What the editor gives to be saved (`richTextJSON`), in a field with none of the options.
globalThis.ClipboardEvent ??= class extends Event {
  clipboardData = null;
} as unknown as typeof ClipboardEvent;

const editors: Editor[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
});
const open = (content: unknown): Editor => {
  const editor = new Editor({ extensions: richTextExtensions(), content: content as never, element: document.createElement('div') });
  editors.push(editor);
  return editor;
};
/** How many line breaks carry a mark. */
const markedBreaks = (json: unknown): number => JSON.stringify(json).match(/\{"type":"hardBreak","marks"/g)?.length ?? 0;

describe('a mark over a line break', () => {
  const words = (marks: unknown[]) => [{ type: 'paragraph', content: [{ type: 'text', marks, text: 'a' }, { type: 'hardBreak' }, { type: 'text', marks, text: 'b' }] }];
  it.each<[string, (editor: Editor) => unknown, unknown[]]>([
    ['bold', (e) => e.chain().selectAll().toggleBold().run(), [{ type: 'bold' }]],
    ['italic', (e) => e.chain().selectAll().toggleItalic().run(), [{ type: 'italic' }]],
    ['a link', (e) => e.chain().selectAll().setLink({ href: 'https://x.is/' }).run(), [{ type: 'link', attrs: { href: 'https://x.is/' } }]],
  ])('%s: the words have it, the break does not, and the text is one that saves', (_name, act, marks) => {
    const editor = open('<p>a<br>b</p>');
    act(editor);
    // The editor itself puts it on the break, which the format refuses.
    expect(markedBreaks(editor.getJSON())).toBe(1);
    expect(richTextDocSchema.safeParse(editor.getJSON()).success).toBe(false);
    const stored = richTextJSON(editor);
    expect(richTextDocSchema.safeParse(stored).data?.content).toEqual(words(marks));
    // Opened again and given back, it is the same.
    expect(JSON.stringify(richTextJSON(open(stored)))).toBe(JSON.stringify(stored));
  });
  it('so does a paste of bold lines', () => {
    const editor = open('<p></p>');
    editor.view.pasteHTML('<ul><li><p><b>a<br>b</b></p></li></ul>');
    expect(markedBreaks(editor.getJSON())).toBe(1);
    expect(richTextDocSchema.safeParse(richTextJSON(editor)).success).toBe(true);
  });
});

it('a text without one is given byte for byte as the editor has it', { timeout: 60_000 }, () => {
  for (let seed = 1; seed <= 50; seed += 1) {
    const editor = open(generateDoc(random(seed)));
    expect(markedBreaks(editor.getJSON())).toBe(0);
    expect(JSON.stringify(richTextJSON(editor)), `seed ${seed}`).toBe(JSON.stringify(editor.getJSON()));
    editor.destroy();
  }
});

it('no document the editor gives holds a mark on a line break, whatever is marked in it', { timeout: 60_000 }, () => {
  let marked = 0;
  for (let seed = 1; seed <= 50; seed += 1) {
    const r = random(seed);
    const editor = open(generateDoc(r));
    for (let step = 0; step < 4; step += 1) {
      const [from, to] = [r.int(editor.state.doc.content.size + 1), r.int(editor.state.doc.content.size + 1)].sort((a, b) => a - b) as [number, number];
      const chain = editor.chain().setTextSelection({ from, to });
      r.pick([() => chain.toggleBold().run(), () => chain.toggleItalic().run(), () => chain.setLink({ href: 'https://x.is/' }).run()])();
      marked += markedBreaks(editor.getJSON());
      const stored = richTextJSON(editor);
      expect(markedBreaks(stored)).toBe(0);
      expect(richTextDocSchema.safeParse(stored).error?.issues ?? [], `seed ${seed}`).toEqual([]);
    }
    editor.destroy();
  }
  expect(marked).toBeGreaterThan(10);
});
