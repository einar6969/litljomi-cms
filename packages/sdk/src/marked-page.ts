import { marksIn, withoutPreviewMarks } from './marks.ts';

// Finding a preview's marked texts and gaps in the page. Only reads the page.

/** A piece of the page that holds the text of one field. */
export type MarkedText = {
  /** `fieldId` of its field's path. */
  field: number;
  /** The largest element with nothing else in it than this field's text. */
  element: Element;
  /** The marked text nodes themselves, for an element that holds the texts of more than one field. */
  nodes: Text[];
};

const visible = (text: string | null): number => withoutPreviewMarks(text ?? '').replace(/\s+/g, '').length;

const SKIPPED = 'script, style, noscript, template, textarea, title';

/** Every marked text under `root`, in the order of the page. */
export function markedTexts(root: Element): MarkedText[] {
  const nodes = new Map<Text, number>();
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const field = marksIn(node.data).at(-1);
    if (field !== undefined && node.parentElement && !node.parentElement.closest(SKIPPED)) nodes.set(node, field);
  }
  // How many characters of an element's text are of the fields marked in it, and which fields those are.
  const held = new Map<Element, { fields: Set<number>; length: number }>();
  for (const [node, field] of nodes) {
    for (let el = node.parentElement; el; el = el === root ? null : el.parentElement) {
      const h = held.get(el) ?? { fields: new Set(), length: 0 };
      h.fields.add(field);
      h.length += visible(node.data);
      held.set(el, h);
    }
  }
  const whole = new Map<Element, boolean>();
  const onlyThis = (el: Element): boolean => {
    const known = whole.get(el);
    if (known !== undefined) return known;
    const h = held.get(el)!;
    const answer = h.fields.size === 1 && h.length === visible(el.textContent);
    whole.set(el, answer);
    return answer;
  };
  const found = new Map<string, MarkedText>();
  const elements = new Map<Element, number>();
  for (const [node, field] of nodes) {
    let element = node.parentElement!;
    while (element !== root && element.parentElement && element.parentElement !== root && onlyThis(element.parentElement)) element = element.parentElement;
    if (!elements.has(element)) elements.set(element, elements.size);
    const key = `${elements.get(element)}:${field}`;
    const here = found.get(key);
    if (here) here.nodes.push(node);
    else found.set(key, { field, element, nodes: [node] });
  }
  return [...found.values()];
}

/**
 * Whether the page under `root` shows anything of the previewed entry (0.5.2): its marker, which stands in every component
 * that renders an entry, or one of its texts, as in a band the layout draws, where there is no marker.
 */
export function showsDraft(root: Element, entryId: string): boolean {
  for (const marker of root.querySelectorAll('[data-cms-entry]')) if (marker.getAttribute('data-cms-entry') === entryId) return true;
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (marksIn(node.data).length > 0 && node.parentElement && !node.parentElement.closest(SKIPPED)) return true;
  }
  return false;
}

/** Where a marked text is in the window. */
export function boxOf({ element, nodes }: Pick<MarkedText, 'element' | 'nodes'>, shared: boolean): DOMRect {
  const range = element.ownerDocument.createRange();
  if (!shared) {
    range.selectNodeContents(element);
    return range.getBoundingClientRect();
  }
  range.setStartBefore(nodes[0]!);
  range.setEndAfter(nodes.at(-1)!);
  return range.getBoundingClientRect();
}

/**
 * The marked text at a point of the page, from the element that is there: the innermost that holds one.
 * Where one element holds the texts of several fields, the one the point is nearest to.
 */
export function textAt(texts: readonly MarkedText[], target: Element | null, x: number, y: number): MarkedText | null {
  for (let el = target; el; el = el.parentElement) {
    const here = texts.filter((t) => t.element === el);
    if (here.length === 1) return here[0]!;
    if (here.length > 1) {
      const distance = (t: MarkedText) => {
        const box = boxOf(t, true);
        return Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
      };
      return here.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    }
  }
  return null;
}

/**
 * The element where a gap is on this page, or null when the page doesn't show it: its marked text, or the
 * picture whose alt text says it, or any text that says it (a site that changed the text lost the mark).
 * `nth`: which of several gaps with the same words this is. `shown`: whether an element is drawn.
 */
export function gapElement(root: Element, texts: readonly MarkedText[], gap: { field: number; text: string; nth: number }, shown: (el: Element) => boolean = () => true): Element | null {
  const own = texts.find((t) => t.field === gap.field);
  if (own) return own.element;
  const images = [...root.querySelectorAll('img')].filter((img) => withoutPreviewMarks(img.alt).trim() === gap.text && shown(img));
  if (images.length > 0) return images[gap.nth] ?? images[0]!;
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (node.parentElement && !node.parentElement.closest(SKIPPED) && marksIn(node.data).length === 0 && node.data.includes(gap.text) && shown(node.parentElement)) return node.parentElement;
  }
  return null;
}

/** The address of a field in the CMS, or null for anything but an http(s) address. */
export function fieldAddress(entryUrl: string | undefined, path?: string): string | null {
  if (!entryUrl) return null;
  try {
    const url = new URL(entryUrl);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username !== '' || url.password !== '') return null;
    if (path !== undefined) url.hash = `reitur=${encodeURIComponent(path)}`;
    return url.href;
  } catch {
    return null;
  }
}
