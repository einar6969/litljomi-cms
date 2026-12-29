// Pasting a picture from the clipboard (MD-08): which pastes bring files to an upload. The library,
// its picker and an image field each listen on the window and decide by where the focus is, because a
// browser sends a paste made outside editable text to the page's body, not to the focused control
// (Chromium), so a handler on the control itself would never hear it.
//
// A paste aimed at text is never taken: an input that takes typed text, a textarea, or anything
// editable (the rich-text editor), whether the event came to it or it only holds the focus. What
// pasting into those does is theirs, unchanged. The files taken go to the upload that a chosen or
// dropped file goes to, with its checks and its messages.
//
// This file imports nothing from the app, so the components and their tests share it.

/** The kinds of `<input>` that text is not typed or pasted into. */
const NOT_TEXT = new Set(['file', 'button', 'submit', 'reset', 'image', 'checkbox', 'radio', 'range', 'color', 'hidden']);

const isElement = (node: unknown): node is Element => typeof Element !== 'undefined' && node instanceof Element;

/** True for what a paste of text belongs to: a text input, a textarea, or editable content and anything inside it. */
export function takesText(node: unknown): boolean {
  if (!isElement(node)) return false;
  const tag = node.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') return !NOT_TEXT.has((node.getAttribute('type') ?? 'text').toLowerCase());
  const editable = node.closest('[contenteditable]');
  return editable !== null && editable.getAttribute('contenteditable')?.toLowerCase() !== 'false';
}

type Clipboard = {
  files?: ArrayLike<File> | null;
  items?: ArrayLike<{ kind: string; getAsFile(): File | null }> | null;
  types?: ArrayLike<string> | null;
};

/** The files a clipboard holds, in its order: its `files`, or its items of the kind `file` where a browser lists none. */
export function pastedFiles(data: Clipboard | null | undefined): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  if (files.length > 0) return files;
  return Array.from(data.items ?? []).flatMap((item) => {
    if (item.kind !== 'file') return [];
    const file = item.getAsFile();
    return file ? [file] : [];
  });
}

/**
 * A paste's files and the element that held the focus, or null when the paste is not an upload's to
 * take: it was aimed at text, a text field has the focus, or the clipboard holds no file.
 */
export function pasteOf(event: ClipboardEvent): { files: File[]; focus: Element | null } | null {
  const focus = typeof document === 'undefined' ? null : document.activeElement;
  if (takesText(event.target) || takesText(focus)) return null;
  const files = pastedFiles(event.clipboardData);
  return files.length > 0 ? { files, focus } : null;
}

/**
 * The files of a paste made into `field`, a text field that an upload has made its own (the picker's
 * search, which holds the focus as the picker opens), or null. Only a clipboard with files and no
 * text is taken: one that also holds text is the field's, as a paste of words always is.
 */
export function pasteInto(event: ClipboardEvent, field: Element | null): File[] | null {
  if (field === null) return null;
  const focus = typeof document === 'undefined' ? null : document.activeElement;
  if (event.target !== field && focus !== field) return null;
  const data: Clipboard | null = event.clipboardData;
  if (Array.from(data?.types ?? []).includes('text/plain')) return null;
  const files = pastedFiles(data);
  return files.length > 0 ? files : null;
}
