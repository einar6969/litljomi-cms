// Checks of a draft that ask before publishing (Phase V, increment 3, F2). Each is a pure function
// of the draft's data and the form's descriptors, and answers findings by place. They are advisory:
// the publish request asks the editor first when the saved draft has findings (`publish-actions`),
// and a confirmed request publishes exactly as any other. Nothing here refuses, and the database
// knows nothing of it. No I/O.
//
// The first of its kind is the placeholder (WR-17): „XX“ typed where a fact is missing. A later check
// joins by adding its function to `CHECKS` and its kind to `Finding`.
import type { FieldDescriptor } from '../form/descriptors';

/** One check's finding: which check, in which field (a path into the data, as the validator's), how many. */
export type Finding = { check: 'placeholder'; path: (string | number)[]; count: number };

export type Check = (data: Record<string, unknown>, fields: readonly FieldDescriptor[]) => Finding[];

/** What an editor types where a fact is missing. Case-sensitive: „xx“ is not it. */
export const PLACEHOLDER = 'XX';

const WORD = /[\p{L}\p{N}_]/u;

/** The character that ends at `index`, and the one that starts there, each whole (a letter beyond the basic plane is two units). */
const charBefore = (text: string, index: number): string => {
  if (index <= 0) return '';
  const low = text.charCodeAt(index - 1);
  return low >= 0xdc00 && low <= 0xdfff && index >= 2 ? text.slice(index - 2, index) : text[index - 1]!;
};
const charAt = (text: string, index: number): string => (index >= text.length ? '' : String.fromCodePoint(text.codePointAt(index)!));

/**
 * Whether a run of text without spaces is an address: a web address, an email address, or a path on
 * the site. „XX“ in one is part of it (`x.is/XX/`), never a placeholder.
 */
const isAddress = (token: string): boolean => /:\/\/|@/.test(token) || /^(www\.|mailto:)/i.test(token) || /^\/[^\s/]/.test(token) || /^[^\s/]+\.[a-z]{2,}\//i.test(token);

/**
 * Where a standalone „XX“ stands in `text`: not next to a letter, a digit or an underscore (so not
 * „XXX“, „XXI“, „MXX“ or „2XX“, and not inside a word), and not in an address. „XX.“, „(XX)“, „XX:XX“
 * and „XX%“ count, each „XX“ for itself. The answer is the position of each.
 */
export function placeholdersIn(text: string): number[] {
  const found: number[] = [];
  // One pass, run by run: whether a run is an address is asked once, however many „XX“ it holds, so the
  // work grows with the text's length alone (it also runs on the server, on whatever a draft holds).
  for (const { 0: run, index } of text.matchAll(/\S+/g)) {
    let address: boolean | undefined;
    for (let at = run.indexOf(PLACEHOLDER); at !== -1; at = run.indexOf(PLACEHOLDER, at + 1)) {
      if (WORD.test(charBefore(run, at)) || WORD.test(charAt(run, at + PLACEHOLDER.length))) continue;
      address ??= isAddress(run);
      if (address) break;
      found.push(index + at);
    }
  }
  return found;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const inText = (value: unknown): number => (typeof value === 'string' ? placeholdersIn(value).length : 0);

/**
 * A node's inline content as one text: neighbouring text nodes joined, whatever their marks, so that
 * „XX“ made of two differently marked halves is seen and „fooXX“ with one half bold is not; anything
 * else inline (a line break) stands as a line break. A link's address is in its mark and is never read.
 * The editor's marks (`form/placeholder-marks.ts`) read a ProseMirror node the same way.
 */
export const inlineText = (content: readonly unknown[]): string => content.map((child) => (isObject(child) && child.type === 'text' && typeof child.text === 'string' ? child.text : '\n')).join('');

/** How many placeholders a rich-text document holds: in its text, and in the alt text and caption of its images, and the caption of its tables. */
export function placeholdersInRichText(doc: unknown): number {
  let count = 0;
  const walk = (node: unknown): void => {
    if (!isObject(node)) return;
    if (node.type === 'image' && isObject(node.attrs)) count += inText(node.attrs.alt) + inText(node.attrs.caption);
    if (node.type === 'table' && isObject(node.attrs)) count += inText(node.attrs.caption);
    if (!Array.isArray(node.content)) return;
    count += placeholdersIn(inlineText(node.content)).length;
    for (const child of node.content) walk(child);
  };
  walk(doc);
  return count;
}

/**
 * How many placeholders one field's own value holds, for the kinds that hold text an editor writes:
 * a text, a rich text, an image's alt text, and a video's title and its still's alt text. Never an
 * address (a link, a video's address), a choice, a date, a number or a reference. A group and a list
 * hold none of their own: their fields and items are looked at each for itself.
 */
export function placeholdersInField(field: FieldDescriptor, value: unknown): number {
  switch (field.kind) {
    case 'text':
      return inText(value);
    case 'richText':
      return placeholdersInRichText(value);
    case 'image':
      return isObject(value) ? inText(value.alt) : 0;
    case 'video':
      return isObject(value) ? inText(value.title) + (isObject(value.still) ? inText(value.still.alt) : 0) : 0;
    default:
      return 0;
  }
}

/** The findings in one field's value, each at its path under `path`, in the form's order. */
function inField(field: FieldDescriptor, value: unknown, path: (string | number)[], found: Finding[]): void {
  if (field.kind === 'group' && field.fields) {
    if (isObject(value)) for (const inner of field.fields) inField(inner, value[inner.key], [...path, inner.key], found);
    return;
  }
  if (field.kind === 'list' && field.of) {
    if (Array.isArray(value)) value.forEach((item, index) => inField(field.of!, isObject(item) ? item.value : undefined, [...path, index, 'value'], found));
    return;
  }
  const count = placeholdersInField(field, value);
  if (count > 0) found.push({ check: 'placeholder', path, count });
}

/** WR-17: every field of the draft that still holds a standalone „XX“. */
export const placeholderCheck: Check = (data, fields) => {
  const found: Finding[] = [];
  for (const field of fields) inField(field, data[field.key], [field.key], found);
  return found;
};

/** The checks that ask before publishing, in the order their findings are told. */
export const CHECKS: readonly Check[] = [placeholderCheck];

/** What every check finds in a draft. Empty: nothing to ask about. */
export const findingsOf: Check = (data, fields) => CHECKS.flatMap((check) => check(data, fields));
