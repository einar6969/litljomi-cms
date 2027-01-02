import type { Bundle, PreviewField } from './bundle.ts';

/**
 * The invisible marks of a preview (architecture §7.5, 0.5.0): in a preview, and only there, each text of
 * the previewed entry ends with zero-width characters that say which field it comes from, so that
 * `CmsPreview` can lead from the text on the page to its field in the CMS. No Node.js import: the browser
 * uses this too.
 *
 * Two characters only, U+200C and U+200D. Of the invisible ones they alone take no width under
 * `letter-spacing` in every engine (U+200B and U+2060 to U+2064 do in Firefox), and they never allow or
 * prevent a line break beside them.
 */
const ZERO = '\u200c';
const ONE = '\u200d';
/** What every mark starts with: no text has these eight in a row by itself. */
const PREFIX = [ZERO, ONE, ZERO, ZERO, ONE, ONE, ZERO, ONE].join('');
const BITS = 32;
// Ends with U+200C, so that a mark never joins an emoji to the one after it.
const MARK = `${PREFIX}((?:${ZERO}|${ONE}){${BITS}})${ZERO}`;

/** The longest path of a field that is marked, and that the CMS takes in an address. */
export const FIELD_PATH_MAX = 500;

/** 32 bits that stand for a field's path (FNV-1a). Two paths of one entry with the same are not worth guarding against: the wrong field opens. */
export function fieldId(path: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(path)) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}

/** The fields the marks in `text` stand for (`fieldId`), in order. */
export const marksIn = (text: string): number[] =>
  [...text.matchAll(new RegExp(MARK, 'gu'))].map(([, bits]) => [...bits!].reduce((id, bit, i) => (bit === ONE ? (id | (1 << i)) >>> 0 : id), 0));

/** `text` as the editor wrote it. For a site that compares a text or puts it in an address, and for a text copied from a preview. */
export const withoutPreviewMarks = (text: string): string => text.replace(new RegExp(MARK, 'gu'), '');

/** `text` with the mark of the field at `path` after its last visible character; a blank text as it is. */
export function markedText(text: string, path: string): string {
  const clean = withoutPreviewMarks(text);
  const end = clean.trimEnd().length;
  if (end === 0) return clean;
  const id = fieldId(path);
  const bits = Array.from({ length: BITS }, (_, i) => ((id >>> i) & 1 ? ONE : ZERO)).join('');
  return `${clean.slice(0, end)}${PREFIX}${bits}${ZERO}${clean.slice(end)}`;
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Inline code is literal: a name or an address to copy. Words beside it carry the field's mark. */
const isCode = (node: Json): boolean => Array.isArray(node.marks) && node.marks.some((mark) => isRecord(mark) && mark.type === 'code');

/** Marks every text node of a rich text but inline code. Addresses, alt texts and captions are attributes, and are left alone. */
function markDoc(node: Json, path: string): void {
  if (node.type === 'text' && typeof node.text === 'string' && !isCode(node)) node.text = markedText(node.text, path);
  if (Array.isArray(node.content)) for (const child of node.content) if (isRecord(child)) markDoc(child, path);
}

/** Marks the text at `path`: keys with `/` between them, and `@<_key>` for a list's item. */
function markAt(data: Json, path: string): void {
  let holder = data;
  let key: string | null = null;
  for (const step of path.split('/')) {
    const value: unknown = key === null ? holder : holder[key];
    if (step.startsWith('@')) {
      const item: unknown = Array.isArray(value) ? value.find((x) => isRecord(x) && x._key === step.slice(1)) : undefined;
      if (!isRecord(item)) return;
      [holder, key] = [item, 'value'];
    } else {
      if (!isRecord(value) || !Object.hasOwn(value, step)) return;
      [holder, key] = [value, step];
    }
  }
  if (key === null) return;
  const value = holder[key];
  if (typeof value === 'string') holder[key] = markedText(value, path);
  else if (isRecord(value) && value.type === 'doc') markDoc(value, path);
}

/**
 * Marks the texts of the previewed entry that the CMS names in `preview.fields`, in place: the CMS knows
 * which values are text, and nothing here guesses. A bundle without `preview`, which every release is,
 * is returned as it is, and so is a preview the CMS gave no address for the entry.
 */
export function withFieldMarks(bundle: Bundle): Bundle {
  const { preview } = bundle;
  if (preview?.entryUrl && preview.fields) markPreviewTexts(bundle.entries, preview.entryId, preview.fields);
  return bundle;
}

/**
 * Marks the texts of one entry at the places named, in place. The CMS does it itself for the reader of a shared link
 * (0.5.2), who is told neither the places nor the entry's address: by the marks `CmsPreview` knows a page that shows
 * something of the draft.
 */
export function markPreviewTexts(entries: Bundle['entries'], entryId: string, places: readonly Pick<PreviewField, 'path'>[]): void {
  for (const list of Object.values(entries)) {
    const entry = list.find((e) => e.id === entryId);
    if (entry) for (const { path } of places) if (path.length <= FIELD_PATH_MAX) markAt(entry.data, path);
  }
}
