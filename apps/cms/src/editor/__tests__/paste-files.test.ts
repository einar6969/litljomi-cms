// @vitest-environment jsdom
// MD-08: which pastes bring files to an upload, and which are text's own.
import { afterEach, describe, expect, it } from 'vitest';
import { pastedFiles, pasteInto, pasteOf, takesText } from '../paste-files';

const png = () => new File([new Uint8Array(4)], 'image.png', { type: 'image/png' });

afterEach(() => {
  document.body.innerHTML = '';
});

const el = (html: string): HTMLElement => {
  document.body.innerHTML = html;
  return document.body.firstElementChild as HTMLElement;
};

/** A paste as the browser sends it: at `target`, with the clipboard's files. */
function paste(target: EventTarget, clipboardData: unknown): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  let seen: Event | null = null;
  const see = (e: Event) => (seen = e);
  window.addEventListener('paste', see, { once: true });
  target.dispatchEvent(event);
  window.removeEventListener('paste', see);
  return seen ?? event;
}

describe('takesText', () => {
  it('is true for what text is typed into', () => {
    expect(takesText(el('<input>'))).toBe(true);
    expect(takesText(el('<input type="search">'))).toBe(true);
    expect(takesText(el('<input type="number">'))).toBe(true);
    expect(takesText(el('<textarea></textarea>'))).toBe(true);
    expect(takesText(el('<div contenteditable="true"><p>texti</p></div>'))).toBe(true);
    expect(takesText(el('<div contenteditable=""><p><strong>texti</strong></p></div>').querySelector('strong'))).toBe(true);
    expect(takesText(el('<div contenteditable="plaintext-only"></div>'))).toBe(true);
  });

  it('is false for everything else', () => {
    expect(takesText(el('<button type="button">Hlaða upp</button>'))).toBe(false);
    expect(takesText(el('<input type="file">'))).toBe(false);
    expect(takesText(el('<input type="checkbox">'))).toBe(false);
    expect(takesText(el('<input type="range">'))).toBe(false);
    expect(takesText(el('<select><option>a</option></select>'))).toBe(false);
    expect(takesText(el('<div contenteditable="false">fast</div>'))).toBe(false);
    expect(takesText(document.body)).toBe(false);
    expect(takesText(null)).toBe(false);
    expect(takesText(document)).toBe(false);
  });
});

describe('pastedFiles', () => {
  it("is the clipboard's files, in order", () => {
    const a = png();
    const b = png();
    expect(pastedFiles({ files: [a, b] })).toEqual([a, b]);
  });

  it('reads the items where the browser lists no files', () => {
    const a = png();
    const items = [
      { kind: 'string', getAsFile: () => null },
      { kind: 'file', getAsFile: () => a },
      { kind: 'file', getAsFile: () => null },
    ];
    expect(pastedFiles({ files: [], items })).toEqual([a]);
  });

  it('is empty for text alone, and for no clipboard', () => {
    expect(pastedFiles({ files: [], items: [{ kind: 'string', getAsFile: () => null }] })).toEqual([]);
    expect(pastedFiles(null)).toEqual([]);
    expect(pastedFiles(undefined)).toEqual([]);
  });
});

describe('pasteOf', () => {
  it('gives the files and where the focus is for a paste outside text', () => {
    const button = el('<button type="button">Velja</button>');
    button.focus();
    const file = png();
    // Chrome sends a paste to the body when nothing editable has the focus.
    const found = pasteOf(paste(document.body, { files: [file] }) as ClipboardEvent);
    expect(found?.files).toEqual([file]);
    expect(found?.focus).toBe(button);
  });

  it('is nothing for a paste aimed at a text field, whatever the clipboard holds', () => {
    const input = el('<input type="text">');
    input.focus();
    expect(pasteOf(paste(input, { files: [png()] }) as ClipboardEvent)).toBeNull();
  });

  it('is nothing while a text field has the focus, though the event came to the body', () => {
    const editor = el('<div contenteditable="true" tabindex="0"></div>');
    editor.focus();
    expect(pasteOf(paste(document.body, { files: [png()] }) as ClipboardEvent)).toBeNull();
  });

  it('is nothing for a paste without files', () => {
    expect(pasteOf(paste(document.body, { files: [] }) as ClipboardEvent)).toBeNull();
  });
});

describe('pasteInto', () => {
  it('gives the files of a paste into the named text field when the clipboard holds no text', () => {
    const search = el('<input type="search">');
    search.focus();
    const file = png();
    expect(pasteInto(paste(search, { files: [file], types: ['Files'] }) as ClipboardEvent, search)).toEqual([file]);
    // The event came to the body while the field holds the focus.
    expect(pasteInto(paste(document.body, { files: [file] }) as ClipboardEvent, search)).toEqual([file]);
  });

  it('leaves a clipboard that also holds text to the field', () => {
    const search = el('<input type="search">');
    search.focus();
    expect(pasteInto(paste(search, { files: [png()], types: ['Files', 'text/plain'] }) as ClipboardEvent, search)).toBeNull();
  });

  it('is nothing for another field, for no field, and without files', () => {
    const both = el('<div><input type="search"><input type="text"></div>');
    const search = both.querySelector<HTMLInputElement>('input[type="search"]')!;
    const other = both.querySelector<HTMLInputElement>('input[type="text"]')!;
    other.focus();
    expect(pasteInto(paste(other, { files: [png()] }) as ClipboardEvent, search)).toBeNull();
    expect(pasteInto(paste(other, { files: [png()] }) as ClipboardEvent, null)).toBeNull();
    search.focus();
    expect(pasteInto(paste(search, { files: [] }) as ClipboardEvent, search)).toBeNull();
  });
});
