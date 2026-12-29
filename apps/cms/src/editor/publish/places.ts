// Where in an entry's form a path of its data is (Phase V, increment 3, F2): a field, a field of a
// group, one item of a list, at any depth. The readiness line (WR-05) and the placeholder question
// (WR-17) both name a place and lead to it by this, so the two cannot name one place two ways.
// No I/O and no component: the server names places with it too.
import { t } from '@/i18n/is';
import type { FieldDescriptor } from '../form/descriptors';

export type Path = readonly (string | number)[];

/**
 * A path whose list positions are replaced by the items' own keys (`_key`), so that it stays with
 * its item when the editor moves or removes items: `['events', { item: 'k3' }, 'value', 'title']`.
 */
export type Step = string | { item: string };

/** A place the form can show and lead to. */
export type Place = {
  /** The top-level field's key: its element is `[data-field="<key>"]`. */
  key: string;
  /** The place as the editor reads it: „Dagskrá 2: Titill“. */
  name: string;
  /** The keys of the list items it is in, outermost first: each is opened on the way. */
  itemKeys: string[];
  /** The id the place's own control has when the form gives it one (`field-<key>-…`); it may not exist. */
  controlId: string;
  /** Where it stands among its neighbours, for the form's order of reading. */
  order: number[];
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const keyOf = (item: unknown): string | null => (isObject(item) && typeof item._key === 'string' ? item._key : null);

/** A video's parts, as its field names them (`fields/VideoField`). */
const VIDEO_PARTS: Record<string, () => string> = { url: () => t.editor.video.url, title: () => t.editor.video.title, still: () => t.editor.video.still };

const within = (outer: string, inner: string): string => t.publish.readiness.within.replace('{outer}', () => outer).replace('{inner}', () => inner);

/**
 * `path` with each list position replaced by the key of the item that stands there in `data`, the
 * data the path was made from. Null when the data holds no such item: the path is not of this data.
 */
export function anchor(path: Path, data: Record<string, unknown>): Step[] | null {
  const steps: Step[] = [];
  let value: unknown = data;
  for (const step of path) {
    if (typeof step === 'number') {
      const key = Array.isArray(value) ? keyOf(value[step]) : null;
      if (key === null) return null;
      steps.push({ item: key });
      value = (value as unknown[])[step];
    } else {
      steps.push(step);
      value = isObject(value) ? value[step] : undefined;
    }
  }
  return steps;
}

/** The steps as a path of positions in `data`; null when an item is gone. */
export function pathNow(steps: readonly Step[], data: Record<string, unknown>): (string | number)[] | null {
  const path: (string | number)[] = [];
  let value: unknown = data;
  for (const step of steps) {
    if (typeof step === 'string') {
      path.push(step);
      value = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[step] : undefined;
      continue;
    }
    const at = Array.isArray(value) ? value.findIndex((item) => (item as { _key?: unknown } | null)?._key === step.item) : -1;
    if (at === -1) return null;
    path.push(at);
    value = (value as unknown[])[at];
  }
  return path;
}

/** `gone`: an item on the way is no longer in the data (the editor removed it). Null: the form has no such field. */
export type Located = Place | 'gone' | null;

/**
 * The place a path leads to in the form as it is now: named with the items' numbers in `data`, which
 * may have moved since the path was anchored. The walk follows the descriptors: a list's items
 * (`{ item }`, then `value`), a group's fields, a video's parts; it stops at the first step they do
 * not know, which is then inside the place it has reached (a link's `href`, an image's `alt`).
 */
export function locate(fields: readonly FieldDescriptor[], steps: readonly Step[], data: Record<string, unknown>): Located {
  const [first, ...rest] = steps;
  const topIndex = typeof first === 'string' ? fields.findIndex((f) => f.key === first) : -1;
  if (topIndex === -1) return null;
  let field = fields[topIndex]!;
  let value: unknown = data[field.key];
  let name = field.label;
  let id = `field-${field.key}`;
  const itemKeys: string[] = [];
  const order = [topIndex];
  for (let i = 0; i < rest.length; i += 1) {
    const step = rest[i]!;
    if (field.kind === 'list' && typeof step !== 'string') {
      const at = Array.isArray(value) ? value.findIndex((item) => keyOf(item) === step.item) : -1;
      if (at === -1) return 'gone';
      name = t.editor.list.item.replace('{label}', () => name).replace('{n}', String(at + 1));
      id = `${id}-${step.item}`;
      itemKeys.push(step.item);
      order.push(at);
      value = (value as unknown[])[at];
      // The item's own value is under `value`; without that step the place is the item itself.
      if (rest[i + 1] !== 'value' || !field.of) break;
      i += 1;
      field = field.of;
      value = isObject(value) ? value.value : undefined;
      continue;
    }
    if (typeof step !== 'string') break;
    if (field.kind === 'group' && field.fields) {
      const at = field.fields.findIndex((f) => f.key === step);
      if (at === -1) break;
      field = field.fields[at]!;
      name = within(name, field.label);
      id = `${id}-${field.key}`;
      order.push(at);
      value = isObject(value) ? value[step] : undefined;
      continue;
    }
    if (field.kind === 'video' && VIDEO_PARTS[step]) {
      name = within(name, VIDEO_PARTS[step]());
      id = `${id}-${step}`;
      order.push(Object.keys(VIDEO_PARTS).indexOf(step));
    }
    break;
  }
  return { key: fields[topIndex]!.key, name, itemKeys, controlId: id, order };
}

/** The form's order of reading: the fields as `rank` orders them, then each place's own position. */
export function byReadingOrder(rank: (key: string) => number): (a: Pick<Place, 'key' | 'order'>, b: Pick<Place, 'key' | 'order'>) => number {
  return (a, b) => {
    const top = rank(a.key) - rank(b.key);
    if (top !== 0) return top;
    for (let i = 1; i < Math.max(a.order.length, b.order.length); i += 1) {
      // The place itself before what is inside it.
      const d = (a.order[i] ?? -1) - (b.order[i] ?? -1);
      if (d !== 0) return d;
    }
    return 0;
  };
}

/** A place's identity while the form is open: the path with its items' keys. */
export const stepsId = (steps: readonly Step[]): string => steps.map((s) => (typeof s === 'string' ? s : `#${s.item}`)).join('/');
