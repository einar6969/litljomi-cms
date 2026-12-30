'use client';

import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { addNoteAction, changeNoteAction, removeNoteAction, type NotesResult } from '@/app/(editor)/t/[tenant]/people-actions';
import { t } from '@/i18n/is';
import { newestFirst, NOTE_MAX, type Note } from '../../people';
import type { Read } from '../../overview';

const n = t.people.notes;

/** A note being written, or one of the reader's own being changed (`noteId`). `failed`: why the last „Vista“ did not go through. */
export type Writing = { field: string | null; noteId: string | null; text: string; remindOn: string; busy: boolean; failed: string | null; gone: boolean };

/** What a note being written is kept under: a new one by the field it is on ('' for the entry), a changed one by its id. */
export const writingKey = ({ field, noteId }: { field: string | null; noteId: string | null }): string => (noteId === null ? `new:${field ?? ''}` : `change:${noteId}`);
export const NEW_ON_ENTRY = writingKey({ field: null, noteId: null });

const NOTHING_WRITTEN: ReadonlyMap<string, Writing> = new Map();
/** The words for a failure (`people-actions.ts`); `other` for one that may pass. */
const why = (result: Extract<NotesResult, { ok: false }>, notFound: string, other: string): string =>
  result.code === 'auth' ? n.signedOut : result.code === 'too_many' ? n.tooMany : result.code === 'not_found' ? notFound : other;
/** An answer that never came is a failure like another: what was typed stays. */
const answerOf = (asked: Promise<NotesResult>): Promise<NotesResult> => asked.catch(() => ({ ok: false, code: 'error' }));

const put = <T,>(map: ReadonlyMap<string, T>, key: string, value: T): ReadonlyMap<string, T> => new Map(map).set(key, value);
const without = <T,>(map: ReadonlyMap<string, T>, key: string): ReadonlyMap<string, T> => new Map([...map].filter(([k]) => k !== key));

/** The places a control may be, best first: the entry's own „Nýr“, or „Meira“ where the card is not there. */
const ADD = ['[data-memo-add=""]', '.bar-menu > button'];
const addOn = (field: string | null): string[] => (field === null ? ADD : [`[data-memo-mark="${CSS.escape(field)}"]`, `[data-memo-add="${CSS.escape(field)}"]`]);
const menuOf = (id: string): string => `[data-memo-menu="${id}"]`;
const textOf = (key: string): string => `[data-memo-form="${CSS.escape(key)}"] textarea`;

/** The first of these that is in view (of any, where nothing has a layout). */
function find(places: readonly string[]): HTMLElement | null {
  const all = places.flatMap((place) => [...document.querySelectorAll<HTMLElement>(place)]);
  return all.find((el) => el.getClientRects().length > 0) ?? all[0] ?? null;
}

/**
 * What this tab last saw of the notes a page was read with. The browser's Back brings a page as it was when it was
 * read, with the very object it was read with, and a note written on it since would seem lost.
 */
const seen = new WeakMap<object, readonly Note[]>();

/**
 * An entry's notes as its form holds them (PP-04, PP-05; decision 117): what the page read, then what each change
 * answers with, and the notes being written. It is kept here, over the form's fields, so that nothing the form does
 * (another version taken, a wider window) loses what was typed. **It never touches the draft:** each change is an
 * action of its own, and neither the autosave nor the draft's version knows of it.
 *
 * `onForm`: the keys whose field stands in the form with its label; a note on any other shows with the entry's own.
 */
export function useNotes({ tenantSlug, userId, entryId, read, onForm }: { tenantSlug: string; userId: string; entryId: string | null; read: Read<Note[]> | undefined; onForm: ReadonlySet<string> }) {
  const [notes, setNotes] = useState<readonly Note[] | null>(() => (read === undefined ? [] : (seen.get(read) ?? (read.ok ? read.value : null))));
  const [writing, setWriting] = useState(NOTHING_WRITTEN);
  const [removing, setRemoving] = useState<ReadonlyMap<string, 'busy' | string>>(new Map<string, string>());
  // Whether a field's notes are open under it: undefined until the field has had the focus or its mark was pressed.
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(new Map<string, boolean>());
  const [said, setSaid] = useState({ count: 0, text: '' });
  const answered = (now: readonly Note[] | null) => {
    if (read !== undefined && now !== null) seen.set(read, now);
    setNotes(now);
  };
  const say = (text: string) => setSaid((last) => ({ count: last.count + 1, text }));

  // Where the focus goes once what was just done has been drawn. Only a focus that went with what was there is
  // moved, unless the editor asked for it: an answer that comes while they type elsewhere takes nothing from them.
  const next = useRef<{ places: readonly string[]; asked: boolean } | null>(null);
  useEffect(() => {
    if (next.current === null) return;
    const { places, asked } = next.current;
    next.current = null;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (asked || lost) find(places)?.focus();
  });

  // The form a menu's item has just opened: the menu gives the focus to it as it closes, not to its trigger.
  const opening = useRef<string | null>(null);
  const returnFocus = () => {
    const key = opening.current;
    opening.current = null;
    return key === null ? null : find([textOf(key)]);
  };

  const all = newestFirst(notes ?? []);
  const ofField = (field: string) => all.filter((note) => note.field === field);
  const own = all.filter((note) => note.field === null || !onForm.has(note.field));
  const fields = [...onForm].filter((key) => all.some((note) => note.field === key));

  const show = (field: string, open: boolean) => setOpened((now) => put(now, field, open));
  const write = (key: string, change: Partial<Writing>) =>
    setWriting((now) => {
      const held = now.get(key);
      return held === undefined ? now : put(now, key, { ...held, ...change });
    });
  const close = (key: string) => setWriting((now) => without(now, key));

  /** Opens the form for a new note, or for one to be changed; one that is open already keeps what is in it. */
  const start = (what: { field: string | null; note?: Note }) => {
    const { field, note } = what;
    const key = writingKey({ field, noteId: note?.id ?? null });
    if (field !== null && onForm.has(field)) show(field, true);
    next.current = { places: [textOf(key)], asked: true };
    opening.current = key;
    setWriting((now) => (now.has(key) ? new Map(now) : put(now, key, { field, noteId: note?.id ?? null, text: note?.text ?? '', remindOn: note?.remind_on ?? '', busy: false, failed: null, gone: false })));
  };
  const cancel = (key: string) => {
    const held = writing.get(key);
    if (held === undefined || held.busy) return;
    next.current = { places: held.noteId === null || held.gone ? addOn(held.field) : [menuOf(held.noteId)], asked: false };
    // One that somebody removed meanwhile goes with the form that found it out.
    if (held.gone && held.noteId !== null) setNotes((now) => now?.filter((note) => note.id !== held.noteId) ?? null);
    close(key);
  };
  const save = async (key: string) => {
    const held = writing.get(key);
    if (entryId === null || held === undefined || held.busy || !canSave(held)) return;
    write(key, { busy: true, failed: null });
    const { field, noteId, text } = held;
    const remindOn = held.remindOn === '' ? null : held.remindOn;
    const result = await answerOf(
      noteId === null ? addNoteAction({ tenant: tenantSlug, entryId, field, text, remindOn }) : changeNoteAction({ tenant: tenantSlug, entryId, noteId, text, remindOn }),
    );
    if (!result.ok) return write(key, { busy: false, gone: result.code === 'not_found', failed: why(result, noteId === null ? t.editor.history.entryGone : n.gone, n.failed) });
    next.current = { places: noteId === null ? addOn(field) : [menuOf(noteId)], asked: false };
    answered(result.notes);
    close(key);
    say(n.added);
  };
  const remove = async (note: Note) => {
    if (entryId === null || removing.get(note.id) === 'busy') return;
    setRemoving((now) => put(now, note.id, 'busy'));
    const result = await answerOf(removeNoteAction({ tenant: tenantSlug, entryId, noteId: note.id }));
    if (!result.ok) return setRemoving((now) => put(now, note.id, why(result, n.removeFailed, n.removeFailed)));
    // The next note of the same list, or the one before the last, and then where one is written.
    const list = note.field !== null && onForm.has(note.field) ? ofField(note.field) : own;
    const at = list.findIndex(({ id }) => id === note.id);
    const beside = [list[at + 1], list[at - 1]].flatMap((other) => (other && result.notes?.some(({ id }) => id === other.id) ? [menuOf(other.id)] : []));
    next.current = { places: [...beside.slice(0, 1), ...addOn(note.field !== null && onForm.has(note.field) ? note.field : null)], asked: false };
    answered(result.notes);
    setRemoving((now) => without(now, note.id));
    say(n.removed);
  };

  return {
    userId,
    /** The entry is made, so there is something to write a note on. */
    made: entryId !== null,
    /** False: the page could not read them, and nothing is claimed of how many there are. */
    read: notes !== null,
    /** Any at all, wherever they show. */
    any: all.length > 0,
    own,
    ofField,
    /** The form's fields that have notes, in its order. */
    fields,
    isOpen: (field: string) => opened.get(field) === true,
    show,
    /** The focus came to something in the field: its notes open under it the first time, and stay as they are after that. */
    focused: (field: string, event: FocusEvent) => {
      if (opened.has(field) || ofField(field).length === 0 || (event.target as Element).closest?.('.lab-end, .memos-on')) return;
      show(field, true);
    },
    writing,
    start,
    write,
    cancel,
    save,
    remove,
    /** 'busy', or why it did not go through. */
    removal: (note: Note) => removing.get(note.id) ?? null,
    said,
    /** For the menus that open a form (ui/Menu). */
    returnFocus,
  };
}

/** Something is written, and no more than a note takes. */
export const canSave = ({ text }: Pick<Writing, 'text'>): boolean => text.trim() !== '' && text.length <= NOTE_MAX;
