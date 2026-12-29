// Undo beside the field (WR-15), and a field set from outside it (F3; TM-13 today, WR-10 later):
// one rule for both, with no I/O. Not a history: each field has at most one change to take back.
//
// A change that can be taken back is remembered as what the field held before it and what it holds
// after it. **The way back stands only while the field still holds exactly what the change left**
// (`undoStands`): once it holds anything else, by the editor, by the newer version after a conflict,
// by a restore, the way back is gone for good, so taking back never puts an older value over a newer
// one. Taking back is an ordinary change of that one field through the form's own change path, so it
// is autosaved, validated and checked for conflicts like any edit (decision 107.8: an undo never
// overwrites a later change).
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { sameValue } from './conflict';

/** One change that can be taken back, and what is said of it („Fjarlægt: Forsíðumynd.“). */
export type Undoable = { line: string; before: unknown; after: unknown };

/** Whether a change can still be taken back: the field holds what the change left, and nothing else. */
export const undoStands = (undo: Undoable | null | undefined, current: unknown): undo is Undoable => undo != null && sameValue(current, undo.after);

/** „Fjarlægt: {what}.“, the words a list says of a removed item, of anything else that is removed. */
export const removedLine = (what: string): string => t.editor.list.gone.replace('{item}', () => what);

export type Removed = {
  /** Removes what the field holds (or sets `next` in its place), remembering it. Only for an explicit remove action. */
  remove: (line: string, next?: unknown) => void;
  /** The last removal while it can be taken back: what was said of it, and the way back. */
  removed: { line: string; undo: () => void } | null;
  /** What a screen reader is told of the last removal or of its taking back. */
  announcement: string;
};

/**
 * A field's own explicit removal, with its way back (WR-15): the image of an image field, a
 * reference, a video's still. `value` and `onChange` are the field's own. The way back lasts until
 * the field next changes or the form is left (the state is the component's), and puts the value back
 * exactly. Ordinary typing and a control's native clearing never go through here.
 */
export function useRemoved(value: unknown, onChange: (value: unknown) => void): Removed {
  const [last, setLast] = useState<Undoable | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const current = useRef(value);
  current.current = value;
  // The removal has reached the field (a parent may render it a moment later than this state).
  const landed = useRef(false);
  useEffect(() => {
    if (last === null) return;
    if (sameValue(value, last.after)) landed.current = true;
    // Anything else in the field since: the way back is gone, and does not come again.
    else if (landed.current) setLast(null);
  }, [value, last]);
  const remove = useCallback(
    (line: string, next?: unknown) => {
      landed.current = false;
      setLast({ line, before: current.current, after: next });
      setAnnouncement(line);
      onChange(next);
    },
    [onChange],
  );
  const stands = undoStands(last, value);
  const undo = useCallback(() => {
    // Asked of the value as it is now, not as it was when the line was drawn.
    if (!undoStands(last, current.current)) return;
    setLast(null);
    setAnnouncement(t.editor.list.undone);
    onChange(last.before);
  }, [last, onChange]);
  return { remove, removed: stands ? { line: last.line, undo } : null, announcement };
}

export type FieldSets = {
  /**
   * Sets one field's value from outside it: through the form's change path, with the field mounted
   * anew so that it shows the value (a field may hold editing state of its own), and with the way back.
   */
  set: (key: string, value: unknown, line: string) => void;
  /** Takes a set back, if it still stands; the field then takes the focus. */
  undo: (key: string) => void;
  /** What is said beside a field whose set can still be taken back. */
  line: (key: string) => string | null;
  /** How many times a field was set from outside: part of its React key, so each set mounts it anew. */
  mark: (key: string) => number;
};

type FieldSetOptions = {
  /** The form's values as they are now, also between two renders. */
  read: () => Record<string, unknown>;
  /** The form's values as rendered. */
  data: Record<string, unknown>;
  /** The form's own change of one field: it schedules the autosave like any edit. */
  change: (key: string, value: unknown) => void;
  /** Bumped when all the form's values are replaced (the newer version after a conflict): every way back goes. */
  generation: number;
  /** Puts the focus in a field once it has been mounted anew after an undo. */
  focus: (key: string) => void;
};

/**
 * Fields set from outside themselves, each with its way back (F3): one field of an earlier version
 * put into the open form (TM-13). The same rule as a field's own removal: the way back stands only
 * while that field still holds exactly what was set.
 */
export function useFieldSets({ read, data, change, generation, focus }: FieldSetOptions): FieldSets {
  const [sets, setSets] = useState<Readonly<Record<string, Undoable>>>({});
  const [marks, setMarks] = useState<Readonly<Record<string, number>>>({});
  const [toFocus, setToFocus] = useState<string | null>(null);
  const bump = (key: string) => setMarks((was) => ({ ...was, [key]: (was[key] ?? 0) + 1 }));
  const without = (was: Readonly<Record<string, Undoable>>, key: string) => Object.fromEntries(Object.entries(was).filter(([k]) => k !== key));

  // The fields' sets that have reached the form's rendered values.
  const landed = useRef(new Set<string>());
  useEffect(() => {
    setSets((was) => {
      const kept = Object.entries(was).filter(([key, undo]) => {
        if (sameValue(data[key], undo.after)) return landed.current.add(key), true;
        // Anything else in the field since it was set: its way back is gone.
        return !landed.current.has(key);
      });
      return kept.length === Object.keys(was).length ? was : Object.fromEntries(kept);
    });
  }, [data]);
  // All the values replaced: nothing set before is what the form holds by this editor's hand.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    landed.current.clear();
    setSets({});
  }, [generation]);

  useEffect(() => {
    if (toFocus === null) return;
    setToFocus(null);
    focus(toFocus);
  }, [toFocus, focus]);

  return {
    set(key, value, line) {
      const before = read()[key];
      landed.current.delete(key);
      change(key, value);
      bump(key);
      setSets((was) => ({ ...was, [key]: { line, before, after: value } }));
    },
    undo(key) {
      const undo = sets[key];
      if (!undoStands(undo, read()[key])) return;
      landed.current.delete(key);
      setSets((was) => without(was, key));
      change(key, undo.before);
      bump(key);
      setToFocus(key);
    },
    line: (key) => (undoStands(sets[key], data[key]) ? sets[key]!.line : null),
    mark: (key) => marks[key] ?? 0,
  };
}
