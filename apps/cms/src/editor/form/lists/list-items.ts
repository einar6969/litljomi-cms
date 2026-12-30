import { newItemKey, type ListItem } from '@litljomi/cms-schema/src/fields/list.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@/i18n/is';
import { useLocked } from '../locked';

const ITEM_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** The stored items, or null when the value is not a list of `{ _key, value }` with unique keys. */
export function itemsOf(value: unknown): ListItem[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const keys = new Set<string>();
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const key = (item as { _key?: unknown })._key;
    if (typeof key !== 'string' || !ITEM_KEY.test(key) || keys.has(key)) return null;
    keys.add(key);
  }
  return value as ListItem[];
}

/** The list's rule in words: "Mest 10 atriði." */
export function listHelp({ min, max }: { min?: number; max?: number }): string | null {
  const l = t.editor.list;
  const say = (s: string) => fill(s, { min: min ?? 0, max: max ?? 0 });
  if (min !== undefined && min > 0 && max !== undefined) return say(l.range);
  if (min !== undefined && min > 0) return say(l.atLeast);
  if (max !== undefined) return say(l.atMost);
  return null;
}

/** `items` with the item at `from` moved to `to`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export const fill = (s: string, values: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (whole, key: string) => (Object.hasOwn(values, key) ? String(values[key]) : whole));

export type ListItems<T> = {
  items: ListItem<T>[];
  /** The stored value is not a list: it is replaced only when the editor adds an item. */
  invalid: boolean;
  full: boolean;
  /** The item's name: its field's label and its place, „Mynd 2“. */
  nameOf: (index: number) => string;
  move: (from: number, to: number) => void;
  remove: (index: number) => void;
  replace: (key: string, value: T | null) => void;
  /** Adds the values at `at` (the end by default) as far as there is room; answers the new keys. */
  add: (values: readonly (T | null)[], at?: number) => string[];
  /** The last removal, until the list changes again: what was said of it, and the way back. */
  removed: { line: string; key: string; undo: () => void } | null;
  /** What the last addition had no room for, until the list changes again. */
  noRoom: string | null;
  /** What a screen reader is told of the last change. */
  announcement: string;
};

/**
 * A stored list for the editors that show it, each its own way: each item's `_key` stays with it, a
 * new item gets a fresh one and an empty list is cleared. Two changes before a render both land. While the
 * draft is locked nothing changes the list, whatever asks: a dragged item is no control a `fieldset` disables.
 */
export function useListItems<T>({ value, onChange, max, label }: { value: unknown; onChange: (value: unknown) => void; max?: number; label: string }): ListItems<T> {
  const stored = itemsOf(value) as ListItem<T>[] | null;
  const locked = useLocked();
  const latest = useRef<ListItem<T>[]>(stored ?? []);
  useEffect(() => {
    latest.current = (itemsOf(value) as ListItem<T>[] | null) ?? [];
  }, [value]);
  const [announcement, setAnnouncement] = useState('');
  const [last, setLast] = useState<{ line: string; key: string; before: ListItem<T>[] } | null>(null);
  const [noRoom, setNoRoom] = useState<string | null>(null);
  const items = stored ?? [];
  const nameOf = useCallback((index: number) => fill(t.editor.list.item, { label, n: index + 1 }), [label]);

  const commit = (next: ListItem<T>[]) => {
    latest.current = next;
    setLast(null);
    setNoRoom(null);
    onChange(next.length === 0 ? undefined : next);
  };

  return {
    items,
    invalid: stored === null,
    full: max !== undefined && items.length >= max,
    nameOf,
    noRoom,
    announcement,
    move(from, to) {
      const current = latest.current;
      if (locked || from === to || to < 0 || to >= current.length) return;
      commit(moveItem(current, from, to));
      setAnnouncement(fill(t.editor.list.moved, { item: nameOf(from), n: to + 1, total: current.length }));
    },
    remove(index) {
      const before = latest.current;
      if (locked || index < 0 || index >= before.length) return;
      commit(before.filter((_, i) => i !== index));
      setLast({ line: fill(t.editor.list.gone, { item: nameOf(index) }), key: before[index]!._key, before });
      setAnnouncement(fill(t.editor.list.removed, { item: nameOf(index) }));
    },
    replace(key, next) {
      if (locked) return;
      commit(latest.current.map((item) => (item._key === key ? { _key: key, value: next } : item)));
    },
    add(values, at = latest.current.length) {
      if (locked) return [];
      const room = max === undefined ? values.length : Math.max(0, max - latest.current.length);
      const fresh = values.slice(0, room).map((v) => ({ _key: newItemKey(), value: v }));
      if (fresh.length === 0) return [];
      const next = [...latest.current];
      next.splice(at, 0, ...fresh);
      commit(next);
      if (fresh.length < values.length) {
        const line = fill(t.editor.list.noRoom, { n: fresh.length });
        setNoRoom(line);
        setAnnouncement(line);
      }
      return fresh.map((item) => item._key);
    },
    removed: last && {
      line: last.line,
      key: last.key,
      undo: () => {
        if (locked) return;
        commit(last.before);
        setAnnouncement(t.editor.list.undone);
      },
    },
  };
}
