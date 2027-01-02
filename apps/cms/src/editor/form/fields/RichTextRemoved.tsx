'use client';

import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';
import { useEffect, useState } from 'react';
import { t } from '@/i18n/is';
import { focusText } from '../rich-text-links';
import { removedLine } from '../undo';
import { RemovedLine } from '../UndoLine';

/** An image, a table or a component the toolbar's „Fjarlægja“ took out of a text: the document before and after, where it stood, and what it is called. */
export type RemovedBlock = { before: ProseMirrorNode; after: ProseMirrorNode; pos: number; what: string };

/**
 * WR-15 in a text: the toolbar's „Fjarlægja“ on an image, a table or a component can be taken back from under the text, for
 * as long as the text is exactly what the removal left. The rule is the form's (`undo.ts`), asked of
 * the document: any later change, typed or not, and the way back is gone (⌘Z still works in the text,
 * as it always has). Taking back puts the whole document back as it was, with the block selected, as
 * one ordinary edit: the field's own `onUpdate` saves it. Backspace and Delete are the
 * text's own editing and are not wrapped.
 */
export function RichTextRemoved({ editor, removed, onGone }: { editor: Editor; removed: RemovedBlock | null; onGone: () => void }) {
  // Every transaction may be the change that ends it.
  const [, setTick] = useState(0);
  useEffect(() => {
    const changed = () => setTick((n) => n + 1);
    editor.on('transaction', changed);
    return () => {
      editor.off('transaction', changed);
    };
  }, [editor]);
  const [announcement, setAnnouncement] = useState('');
  const line = removedLine(removed?.what ?? '');
  useEffect(() => {
    if (removed !== null) setAnnouncement(line);
  }, [removed, line]);
  const stands = removed !== null && !editor.isDestroyed && editor.state.doc.eq(removed.after);
  useEffect(() => {
    if (removed !== null && !stands) onGone();
  }, [removed, stands, onGone]);
  const undo = () => {
    if (removed === null || editor.isDestroyed) return;
    // Asked of the document as it is now, before anything is touched, the focus included.
    if (!editor.state.doc.eq(removed.after)) return onGone();
    const done = editor
      .chain()
      .command(({ tr, state }) => {
        if (!state.doc.eq(removed.after)) return false;
        tr.replaceWith(0, tr.doc.content.size, removed.before.content);
        return true;
      })
      .setNodeSelection(removed.pos)
      .run();
    if (done) {
      // The focus after the change, so that it stays selected (Safari: `focusText`).
      focusText(editor);
      setAnnouncement(t.editor.list.undone);
    }
    onGone();
  };
  return <RemovedLine removed={stands ? { line, undo } : null} announcement={announcement} />;
}
