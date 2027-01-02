// What a copied entry still has to have looked over (WR-10; spec §5.5): the dates, the numbers and the texts
// that came with it, its title, and what the module marks (`confirmOnCopy`). Pure functions of the data and the
// form's descriptors, for the server, which makes the checks with the copy and says which are open, and for the
// form, which follows them as the editor types. No I/O.
import { pathNow, type Step } from '../publish/places';
import type { FieldDescriptor } from './descriptors';
import { isEmpty } from './version-refs';

/** A place still open as the page read it: the value there is the one that was copied, and nobody has confirmed it. `place` is `stepsId(steps)`. */
export type OpenCheck = { place: string; steps: Step[] };

/** The most a copy records (the database's own bound); over it, the fields they are in stand for them. */
export const MAX_CHECKS = 200;
/** The longest place the database takes. */
const MAX_PLACE = 1000;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a rich text says or shows anything: a text, or a node that is something by itself (an image, a component). */
const saysNothing = (node: unknown): boolean => {
  if (!isObject(node)) return true;
  if (typeof node.text === 'string') return node.text.trim() === '';
  if (node.type === 'table' && isObject(node.attrs) && typeof node.attrs.caption === 'string' && node.attrs.caption.trim() !== '') return false;
  if (Array.isArray(node.content) && node.content.length > 0) return node.content.every(saysNothing);
  return ['doc', 'paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'hardBreak', 'table', 'tableRow', 'tableCell'].includes(String(node.type));
};

const holdsNothing = (field: FieldDescriptor, value: unknown): boolean => isEmpty(value) || (field.kind === 'richText' && saysNothing(value));

/** What goes stale in a copy, whatever the module: a text once, whole. */
const ALWAYS = new Set(['date', 'datetime', 'number', 'richText']);

/**
 * The places of `data` to look over in a copy, the title first and then in the fields' order, at any depth. A
 * field the module marks is one place, whatever is in it; one marked `false` is left out with all it holds. A
 * list whose items have no field frame of their own (a gallery, cards, lines) is one place where they would
 * have been.
 */
export function placesToCheck(fields: readonly FieldDescriptor[], titleKey: string, data: Record<string, unknown>): Step[][] {
  const found: Step[][] = [];
  const walk = (field: FieldDescriptor, value: unknown, steps: Step[]): void => {
    if (field.confirmOnCopy === false || holdsNothing(field, value)) return;
    if (field.confirmOnCopy === true || ALWAYS.has(field.kind)) return void found.push(steps);
    if (field.kind === 'group' && field.fields && isObject(value)) for (const inner of field.fields) walk(inner, value[inner.key], [...steps, inner.key]);
    if (field.kind === 'list' && field.of && Array.isArray(value)) {
      const before = found.length;
      for (const item of value) if (isObject(item) && typeof item._key === 'string') walk(field.of, item.value, [...steps, { item: item._key }, 'value']);
      if (field.view !== undefined && found.length > before) found.splice(before, Infinity, steps);
    }
  };
  for (const field of [...fields].sort((a, b) => Number(b.key === titleKey) - Number(a.key === titleKey))) {
    if (field.key !== titleKey) walk(field, data[field.key], [field.key]);
    else if (field.confirmOnCopy !== false && !holdsNothing(field, data[titleKey])) found.push([titleKey]);
  }
  return found;
}

/** The id of a place, and whether it fits where it is stored. */
export const fits = (place: string): boolean => place.length <= MAX_PLACE;

/** The value at a place in `data` as it is now; undefined when an item on the way is gone. */
export function valueAt(steps: readonly Step[], data: Record<string, unknown>): unknown {
  let value: unknown = data;
  for (const step of pathNow(steps, data) ?? [null]) value = step !== null && typeof value === 'object' && value !== null ? (value as Record<string | number, unknown>)[step] : undefined;
  return value;
}
