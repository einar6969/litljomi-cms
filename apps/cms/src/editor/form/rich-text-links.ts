// The link control of a rich-text field, where it meets the text (WR-01, WR-02): when ⌘K is the
// text's own, what the caret's link leads to, and the address a link gets from what is typed into the
// control. No I/O and no component.
import { canonicalHref } from '@litljomi/rich-text';
import { addressHref } from '@litljomi/rich-text/editor';
import { NodeSelection, Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import { Extension, type Editor, type Extensions } from '@tiptap/react';
import { isSearchKey } from '@/ui/search-key';

/**
 * Whether ⌘K (Ctrl+K) is the text's: only with words selected, or with the caret in a link. A caret
 * anywhere else, a selected image, and a selection that holds no words leave the key to universal
 * search, as everywhere outside a text.
 */
export function linkKeyApplies(editor: Editor): boolean {
  const { selection, doc } = editor.state;
  if (selection instanceof NodeSelection) return false;
  if (selection.empty) return editor.isActive('link');
  return doc.textBetween(selection.from, selection.to, ' ').trim() !== '';
}

/**
 * The extensions with the link key: where it applies it calls `open` and is handled, so the browser
 * does nothing with it (`preventDefault`, which ProseMirror calls for a handled key) and the sidebar's
 * listener, which opens the search, leaves it alone. Where it does not apply the key goes on as it was.
 * The key is read from the event, as the sidebar reads it (`isSearchKey`), and not through a keymap:
 * a keymap's `Mod-k` is Ctrl alone off a Mac, and answers ⌘⇧K too.
 */
export function withLinkKey(extensions: Extensions, open: () => void): Extensions {
  return [
    ...extensions,
    Extension.create({
      name: 'linkKey',
      addProseMirrorPlugins() {
        const editor = this.editor;
        return [
          new Plugin({
            key: new PluginKey('linkKey'),
            props: {
              handleKeyDown: (_view, event) => {
                if (!isSearchKey(event) || !linkKeyApplies(editor)) return false;
                open();
                return true;
              },
            },
          }),
        ];
      },
    }),
  ];
}

/** What the link at the caret, or on the selection, leads to: an address, an entry or a file; all null where there is none. */
export type LinkTarget = { linked: boolean; href: string; entry: string | null; file: string | null };

const refOf = (value: unknown): string | null => {
  const ref = (value as { _ref?: unknown } | null | undefined)?._ref;
  return typeof ref === 'string' ? ref : null;
};

export function linkTarget(editor: Editor): LinkTarget {
  const attrs = editor.getAttributes('link');
  return { linked: editor.isActive('link'), href: typeof attrs.href === 'string' ? attrs.href : '', entry: refOf(attrs.entry), file: refOf(attrs.asset) };
}

/**
 * The href for what was typed into the control's address input: as the one rule for links takes it
 * (a whole address, `mailto:`, or a path on the site), or, for an address written as it is said
 * (`www.x.is`, `x.is/verk`, `a@b.is`), that address with `https://` or `mailto:`. It is written here on
 * purpose, so it is not held to the care with which an address is guessed at in running text
 * (`þjóðskrá.is` and `X.IS` are taken). Null when it is neither; the control then says so.
 */
export function typedHref(text: string): string | null {
  const typed = text.trim();
  return canonicalHref(typed) ?? addressHref(typed, { deliberate: true });
}

/**
 * How long the text's selection is watched after it takes the focus back (`focusText`), in
 * milliseconds. A time and not a number of frames: a display may draw twice as many in it.
 */
const SETTLE_MS = 70;

/**
 * Gives the text the focus back with the selection it has, after a control or a picker that worked on
 * it: `focus` does the focusing, by default the editor's own (`commands.focus`, which also scrolls the
 * caret into view).
 *
 * Safari gives an editable that takes the focus a caret at its start, and where the page was changing
 * as it did (a picker closing, the link control going away) it does so a moment after the editor has
 * put its own selection back. The editor then takes that caret for a move by the person, and what is
 * typed next lands at the top of the text (seen in WebKit, 2026-12-29: every time after an entry was
 * linked with nothing selected). So for a moment after the focus, a caret that has jumped to the
 * start of an unchanged text (the document's start, or its first place in words, which in a text that
 * begins with an image is further in) is put back where the selection was. Nothing else is touched: a
 * text that changed, or a selection anywhere else, is the person's own.
 */
export function focusText(editor: Editor, focus: () => void = () => void editor.commands.focus()): void {
  if (editor.isDestroyed) return;
  const { doc, selection } = editor.state;
  focus();
  const starts = [Selection.atStart(doc), Selection.findFrom(doc.resolve(0), 1, true)];
  const until = performance.now() + SETTLE_MS;
  const settle = () => {
    if (editor.isDestroyed || editor.state.doc !== doc) return;
    const now = editor.state.selection;
    // Position 0 is a caret only before a leading image (a gap cursor), as a caret at the very start is read there.
    const atStart = (now.empty && now.from === 0) || starts.some((start) => start !== null && now.eq(start));
    if (!now.eq(selection) && atStart && editor.view.hasFocus()) {
      editor.view.dispatch(editor.state.tr.setSelection(selection));
      return;
    }
    if (performance.now() < until) requestAnimationFrame(settle);
  };
  requestAnimationFrame(settle);
}
