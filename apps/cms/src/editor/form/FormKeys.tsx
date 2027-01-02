'use client';

import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { t } from '@/i18n/is';
import { Dialog } from '@/ui/Dialog';
import { isTyping } from '../SearchShortcut';
import type { FieldDescriptor } from './descriptors';

const k = t.editor.keys;
const r = t.editor.richText;

/** What some keys do. `keys`: each inner list is pressed together; several are a pair or alternatives. */
export type KeyRow = { does: string; keys: string[][] };
export type KeyGroup = { label: string; rows: KeyRow[] };
/** What the form's texts take, whose keys are listed only then (decision 122.4). */
export type TextKeys = { code?: boolean; tables?: boolean };

/** Whether any of a form's texts, at any depth, takes inline code or tables. */
export function textKeys(fields: readonly FieldDescriptor[]): TextKeys {
  const inside = fields.flatMap((f) => [...(f.fields ?? []), ...(f.of ? [f.of] : [])]);
  const deeper = inside.length > 0 ? textKeys(inside) : {};
  return { code: deeper.code === true || fields.some((f) => f.code === true), tables: deeper.tables === true || fields.some((f) => f.tables === true) };
}

/**
 * The keys there are, as „?“ lists them: universal search (ui/Sidebar) and a list's search
 * (editor/SearchShortcut), ⌘S and „?“ here, the rich text's own (Tiptap's, for the marks and nodes
 * `packages/rich-text` leaves on: its keys, and what it turns typed at the start of a line into; and
 * ⌘K, which in a text with words selected or the caret in a link opens „Tengill“, form/rich-text-links), and
 * the keys that reorder a list (a handle's arrows, editor/drag-order and the list field; a line's
 * Alt and arrows, form/lists/TextLines). A key that is added or taken away is added or taken away here.
 * On a Mac with its signs, elsewhere by name.
 */
export function keyGroups(mac: boolean, { code = false, tables = false }: TextKeys = {}): KeyGroup[] {
  const mod = mac ? '⌘' : 'Ctrl';
  const alt = mac ? '⌥' : 'Alt';
  const shift = mac ? '⇧' : 'Shift';
  return [
    {
      label: k.general,
      rows: [
        { does: k.search, keys: [[mod, 'K']] },
        { does: k.listSearch, keys: [['/']] },
        { does: k.save, keys: [[mod, 'S']] },
        { does: k.show, keys: [['?']] },
      ],
    },
    {
      label: k.text,
      rows: [
        { does: r.bold, keys: [[mod, 'B']] },
        { does: r.italic, keys: [[mod, 'I']] },
        ...(code ? [{ does: r.code, keys: [[mod, 'E']] }] : []),
        { does: r.heading2, keys: [[mod, alt, '2']] },
        { does: r.heading3, keys: [[mod, alt, '3']] },
        { does: r.bulletList, keys: [[mod, shift, '8']] },
        { does: r.orderedList, keys: [[mod, shift, '7']] },
        { does: r.blockquote, keys: [[mod, shift, 'B']] },
        { does: r.hardBreak, keys: [[shift, 'Enter']] },
        ...(tables ? [{ does: k.tableCell, keys: [['Tab'], [shift, 'Tab']] }, { does: k.tableRow, keys: [['Enter']] }] : []),
        { does: k.link, keys: [[mod, 'K']] },
        { does: k.undo, keys: [[mod, 'Z']] },
        { does: k.redo, keys: [[mod, shift, 'Z']] },
      ],
    },
    {
      label: k.typed,
      rows: [
        { does: r.heading2, keys: [['##', k.space]] },
        { does: r.heading3, keys: [['###', k.space]] },
        { does: r.bulletList, keys: [['-', k.space]] },
        { does: r.orderedList, keys: [['1.', k.space]] },
        { does: r.blockquote, keys: [['>', k.space]] },
      ],
    },
    {
      label: k.lists,
      rows: [
        { does: k.moveItem, keys: [['↑'], ['↓']] },
        { does: k.moveLine, keys: [[alt, '↑'], [alt, '↓']] },
      ],
    },
  ];
}

/** ⌘S, or Ctrl+S. */
export const isSaveKey = (event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): boolean => (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's';

/** Something is open over the page: a dialog (ui/Dialog, the search) or a menu. */
const overlayOpen = (): boolean => document.querySelector('dialog[open], [role="dialog"], [role="menu"]') !== null;

/**
 * The entry form's keys (WR-14). ⌘S, or Ctrl+S, saves now (`onSave`) wherever the focus is, a field
 * included but for a note's form, whose keys are its own (together/Notes.tsx), and the browser's „save page“ never opens; held down, it saves once. „?“ opens the list of
 * keys (`help`), but not while typing in a field, where it is a question mark, and not while a dialog
 * or a menu is open. Publishing has no key: it stays a deliberate press (decision 113).
 */
export function FormKeys({ onSave, help = true, text }: { onSave: () => void; help?: boolean; text?: TextKeys }) {
  const [open, setOpen] = useState(false);
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (isSaveKey(event)) {
        event.preventDefault();
        if (!event.repeat) onSave();
        return;
      }
      if (!help || event.key !== '?' || mod || event.altKey || event.repeat) return;
      if (isTyping(event.target) || overlayOpen()) return;
      event.preventDefault();
      returnTo.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSave, help]);
  return open ? <KeysDialog text={text} returnFocus={returnTo} onClosed={() => setOpen(false)} /> : null;
}

/** The list of keys, in a simple dialog: Escape or its close button closes it, and the focus goes back where it was. */
function KeysDialog({ text, returnFocus, onClosed }: { text: TextKeys | undefined; returnFocus: RefObject<HTMLElement | null>; onClosed: () => void }) {
  const id = useId();
  // The signs of the keyboard in use, known once the dialog is in the browser (it is never rendered on the server).
  const [mac] = useState(() => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform));
  return (
    <Dialog title={k.title} icon={{ name: 'info' }} onClosed={onClosed} returnFocus={returnFocus} className="dlg-keys" testId="keys-dialog">
      {() => (
        <div className="keys">
          {keyGroups(mac, text).map((group, g) => (
            <section key={group.label} aria-labelledby={`${id}-${g}`}>
              <h3 id={`${id}-${g}`} className="lab">
                {group.label}
              </h3>
              <dl>
                {group.rows.map((row) => (
                  <div key={row.does} className="keys-row">
                    <dt>{row.does}</dt>
                    <dd>
                      {row.keys.map((combo, c) => (
                        <span key={c} className="keys-combo">
                          {combo.map((cap) => (
                            <kbd key={cap} className="kbd">
                              {cap}
                            </kbd>
                          ))}
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}
