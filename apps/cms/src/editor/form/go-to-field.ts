import { OPEN_ITEM_EVENT } from './refused-items';

/**
 * A place in the form to lead the editor to: a top-level field, one item of its list (`itemKey`, as a
 * refusal names it), or a place inside items at any depth (`itemKeys`, outermost first) with the id
 * its own control has where the form gives it one (`controlId`; `publish/places.ts`).
 */
export type FieldTarget = {
  key: string;
  /** A refusal's list item by position: its field's own control is then not the place. */
  item?: number;
  itemKey?: string;
  itemKeys?: readonly string[];
  controlId?: string;
};

const FOCUSABLE = 'input:not([type="hidden"]), textarea, select, [contenteditable="true"], button, [tabindex]:not([tabindex="-1"])';

/**
 * The control in `within` that holds the value: the first that takes the focus and is neither an
 * item's handle nor in a text's toolbar nor a note's at the label, which stand before the value they are for. The first
 * of any kind where there is no other.
 */
const controlIn = (within: Element | null | undefined): HTMLElement | undefined => {
  const all = [...(within?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
  return all.find((el) => el.closest('[data-handle], [role="toolbar"], .lab-end') === null) ?? all[0];
};

/**
 * Brings a place in the form into view and puts the focus in it: every list item on the way is opened
 * (a list that closes its items listens for the event), the innermost is scrolled to under the bar, and
 * the focus goes to the place's own control, or to the first one there that holds a value (`controlIn`; a file
 * input is visually hidden but reached through its label). A place the form no longer has does nothing.
 */
export function goToField(f: FieldTarget): void {
  const wrap = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(f.key)}"]`);
  if (!wrap) return;
  let target: HTMLElement = wrap;
  const keys = f.itemKeys ?? (f.itemKey !== undefined ? [f.itemKey] : []);
  for (const key of keys) {
    const item = target.querySelector(`[data-item-key="${CSS.escape(key)}"]`);
    if (!(item instanceof HTMLElement)) break;
    // Open before the focus moves into the item.
    item.dispatchEvent(new CustomEvent(OPEN_ITEM_EVENT, { bubbles: true }));
    target = item;
  }
  const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' });
  const named = f.controlId !== undefined ? document.getElementById(f.controlId) : f.item === undefined && keys.length === 0 ? document.getElementById(`field-${f.key}`) : null;
  // Only a control of this very field: an id is never trusted to be the form's own.
  const own = named !== null && wrap.contains(named) ? named : null;
  // A place named by its control's id that is a group of controls (a list, a video) gives the focus to its first.
  const inOwn = f.controlId !== undefined ? controlIn(own) : null;
  const control = (own?.matches(FOCUSABLE) ? own : inOwn) ?? controlIn(target.querySelector('[data-item-body]')) ?? controlIn(target);
  control?.focus({ preventScroll: true });
}
