// What a comparison with an earlier version says (decision 111.2): which fields differ, what a restore
// would take from the draft, and each value in words. No I/O; the component only lays it out.
import { richTextDocSchema, toPlainText } from '@litljomi/rich-text';
import { t } from '@/i18n/is';
import { formatDate, formatDateTime, formatDayMonth } from '@/lib/icelandic-date';
import { isSingular } from '../overview';
import { componentInWords, describeValue, sameValue, type ChangedField } from './conflict';
import type { FieldDescriptor } from './descriptors';
import { formatNumber } from './fields/NumberField';
import { differs, isEmpty, refsOf, type Compared, type EntryState, type FileState, type ImageUse } from './version-refs';

const h = t.editor.history;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const count = (n: number, one: string, many: string): string => (isSingular(n) ? one : many).replace('{n}', String(n));

export type Differences = {
  /** What the version stands beside: the newest published version, or the draft while the entry is off the site. */
  against: 'newest' | 'draft';
  changed: FieldDescriptor[];
  same: FieldDescriptor[];
  /** The fields whose unpublished changes a restore would take from the draft. */
  lost: FieldDescriptor[];
  /** A restore would change nothing. */
  draftIsVersion: boolean;
};

/** The fields in the form's order. A change is lost only where the draft differs both from what is published and from the version. */
export function differencesOf(fields: readonly FieldDescriptor[], c: Compared, withdrawn: boolean): Differences {
  const against = withdrawn || !c.newest.published ? 'draft' : 'newest';
  const other = against === 'draft' ? c.draft : c.newest.data;
  const changed = fields.filter((f) => differs(c.version[f.key], other[f.key]));
  return {
    against,
    changed,
    same: fields.filter((f) => !changed.includes(f)),
    lost: fields.filter((f) => differs(c.draft[f.key], c.newest.data[f.key]) && differs(c.draft[f.key], c.version[f.key])),
    draftIsVersion: !fields.some((f) => differs(c.draft[f.key], c.version[f.key])),
  };
}

/**
 * TM-13: whether one field of the version can be put into the form by itself. `same`: the draft
 * already holds it, so there is nothing to fetch. `gone`: it refers to a picture, a document or an entry
 * that is deleted, which a draft cannot save (`cms.draft_refs` names only what exists); something in the
 * trash still exists, and the comparison says of it that it is there. Otherwise `ok`.
 */
export function fetchable(field: FieldDescriptor, c: Compared): 'ok' | 'same' | 'gone' {
  const value = c.version[field.key];
  if (!differs(value, c.draft[field.key])) return 'same';
  const refs = refsOf(value);
  const goneFile = [...refs.images.map((image) => image.id), ...refs.documents].some((id) => (c.files[id]?.state ?? 'gone') === 'gone');
  const goneEntry = refs.entries.some((id) => (c.entries[id]?.state ?? 'gone') === 'gone');
  return goneFile || goneEntry ? 'gone' : 'ok';
}

export type ImageChanges = {
  /** For each image of `a`, whether `b` doesn't have it (an image used twice counts twice). */
  added: boolean[];
  /** How many of `b`'s aren't in `a`. */
  removed: number;
  /** The images both have come in another order. */
  reordered: boolean;
  /** The images both have whose alt text differs. */
  altered: { index: number; a: ImageUse; b: ImageUse }[];
  /** The images both have whose caption differs: set, changed or taken away (an image in a text, MD-06). */
  captioned: { index: number; a: ImageUse; b: ImageUse }[];
};

export function imageChanges(a: readonly ImageUse[], b: readonly ImageUse[]): ImageChanges {
  const left = new Map<string, number[]>();
  b.forEach((use, i) => left.set(use.id, [...(left.get(use.id) ?? []), i]));
  const matched = a.map((use) => left.get(use.id)?.shift());
  const kept = new Set(matched);
  const inA = a.filter((_, i) => matched[i] !== undefined);
  const inB = b.filter((_, i) => kept.has(i));
  return {
    added: matched.map((i) => i === undefined),
    removed: b.length - inB.length,
    reordered: inA.some((use, i) => use.id !== inB[i]!.id),
    altered: a.flatMap((use, index) => {
      const i = matched[index];
      return i === undefined || b[i]!.alt === use.alt ? [] : [{ index, a: use, b: b[i]! }];
    }),
    captioned: a.flatMap((use, index) => {
      const i = matched[index];
      return i === undefined || captionOf(b[i]!) === captionOf(use) ? [] : [{ index, a: use, b: b[i]! }];
    }),
  };
}

/** A use's caption; '' where it has none. */
export const captionOf = (use: ImageUse): string => use.caption ?? '';

export const imagesDiffer = (c: ImageChanges): boolean => c.added.includes(true) || c.removed > 0 || c.reordered || c.altered.length > 0 || c.captioned.length > 0;

/** Whether pictures are all the field has: an image, or a list of them. */
export const isPictures = (field: FieldDescriptor): boolean => field.kind === 'image' || (field.kind === 'list' && field.of?.kind === 'image');

type Entries = Record<string, EntryState>;

function entryText(ref: unknown, entries: Entries): string {
  const entry = isObject(ref) && typeof ref._ref === 'string' ? entries[ref._ref] : undefined;
  if (!entry || entry.state === 'gone') return h.entryGone;
  const title = entry.title ?? t.entries.untitled;
  return entry.state === 'trashed' ? `${title} (${t.entries.statuses.archived})` : title;
}

/**
 * A field's value in words, as the form shows it: a choice by its label, a date in Icelandic, an entry
 * by its title, rich text by its plain text. Pictures are left out, for they are shown. Empty: ''.
 * `nested`: inside a list or a group, on one line.
 */
export function valueText(field: FieldDescriptor, value: unknown, entries: Entries, nested = false): string {
  if (isEmpty(value) || field.kind === 'image') return '';
  switch (field.kind) {
    case 'text':
      return String(value);
    case 'number':
      return typeof value === 'number' ? formatNumber(value) : String(value);
    case 'select':
      return field.options?.find((o) => o.value === value)?.label ?? String(value);
    case 'date':
      return formatDate(String(value)) || String(value);
    case 'datetime':
      return formatDateTime(String(value)) || String(value);
    case 'richText': {
      const doc = richTextDocSchema.safeParse(value);
      return doc.success ? toPlainText(doc.data, (attrs) => componentInWords(attrs, field.components ?? [])) : describeValue(value);
    }
    case 'reference':
      return entryText(value, entries);
    case 'link':
      return isObject(value) && value.entry !== undefined ? entryText(value.entry, entries) : describeValue(value);
    case 'video':
      return isObject(value) ? [value.title, value.url].filter((s) => typeof s === 'string' && s !== '').join(nested ? ', ' : '\n') : describeValue(value);
    case 'group':
      return isObject(value) && field.fields ? groupText(field.fields, value, entries, nested) : describeValue(value);
    case 'list':
      return Array.isArray(value) && field.of ? listText(field.of, value, entries, nested) : describeValue(value);
    default:
      return describeValue(value);
  }
}

const groupText = (fields: readonly FieldDescriptor[], value: Record<string, unknown>, entries: Entries, nested: boolean): string =>
  fields
    .map((f) => ({ label: f.label, text: valueText(f, value[f.key], entries, true) }))
    .filter(({ text }) => text !== '')
    .map(({ label, text }) => `${label}: ${text}`)
    .join(nested ? '; ' : '\n');

/** Choices and entries on one line, as the form's own lists of them; anything else a line each. An item that is only a picture has no words. */
function listText(of: FieldDescriptor, items: readonly unknown[], entries: Entries, nested: boolean): string {
  if (of.kind === 'image') return '';
  const texts = items.map((item) => {
    const value = isObject(item) ? item.value : item;
    return valueText(of, value, entries, true) || (refsOf(value).images.length > 0 ? '' : t.editor.resolve.empty);
  });
  const separator = of.kind === 'select' || of.kind === 'reference' ? ', ' : nested ? '; ' : '\n';
  return texts.filter((text) => text !== '').join(separator);
}

const itemValues = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.map((item) => JSON.stringify(isObject(item) && 'value' in item ? item.value : item)) : null;

/** Whether two lists hold the same items in another order. */
function onlyReordered(a: unknown, b: unknown): boolean {
  const [x, y] = [itemValues(a), itemValues(b)];
  return x !== null && y !== null && !sameValue(x, y) && sameValue([...x].sort(), [...y].sort());
}

/** A mark, a heading, a list, a quote or a link's target, and the stretch of the text it is on. */
type Span = { key: string; from: number; to: number };

/**
 * A value's texts in one, how they are formatted and what they link to, in order: headings, lists,
 * quotes, tables with their headings, components, bold, italic and code, and each link's target. One mark over neighbouring words counts once.
 */
function textMarks(value: unknown): { text: string; format: Span[]; links: Span[]; cells: string[][][] } {
  const cells: string[][][] = [];
  let text = '';
  const format: Span[] = [];
  const links: Span[] = [];
  const inline = (nodes: readonly unknown[]) => {
    let open = new Map<string, Span>();
    for (const node of nodes) {
      if (!isObject(node) || node.type !== 'text') continue;
      const from = text.length;
      text += String(node.text);
      const here = new Map<string, Span>();
      for (const mark of (Array.isArray(node.marks) ? node.marks : []).filter(isObject)) {
        const isLink = mark.type === 'link';
        const key = isLink ? JSON.stringify(mark.attrs) : String(mark.type);
        const span = open.get(key) ?? { key, from, to: from };
        if (!open.has(key)) (isLink ? links : format).push(span);
        span.to = text.length;
        here.set(key, span);
      }
      open = here;
    }
    text += '\n';
  };
  const block = (node: unknown): void => {
    if (!isObject(node)) return;
    const content = Array.isArray(node.content) ? node.content : [];
    // A table's caption is text; its headings are how it is formatted.
    const attrs = node.type === 'table' && isObject(node.attrs) ? { ...node.attrs, caption: undefined } : node.attrs;
    const span = { key: `${String(node.type)} ${JSON.stringify(attrs ?? null)}`, from: text.length, to: 0 };
    if (['heading', 'bulletList', 'orderedList', 'blockquote', 'table', 'component'].includes(String(node.type))) format.push(span);
    if (node.type === 'table') cells.push(content.filter(isObject).map((row) => (Array.isArray(row.content) ? row.content : []).map(cellWords)));
    if (node.type === 'table' && isObject(node.attrs)) text += `${String(node.attrs.caption)}\n`;
    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') inline(content);
    else content.forEach(block);
    span.to = text.length;
  };
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isObject(v)) {
      if (v.type === 'doc') block(v);
      else Object.values(v).forEach(walk);
    }
  };
  walk(value);
  return { text, format, links, cells };
}

const cellWords = (cell: unknown): string => (isObject(cell) && Array.isArray(cell.content) ? cell.content.map((node) => (isObject(node) ? String(node.text ?? '') : '')).join('') : '');

/** How many rows and columns each table has. */
const sizes = (cells: string[][][]): [number, number][] => cells.map((table) => [table.length, table[0]?.length ?? 0]);
/** The tables as the comparison shows them (`toPlainText`): a row's cells with a bar between, a row without words not at all. */
const shown = (cells: string[][][]): string[] => cells.map((table) => table.map((row) => (row.every((cell) => cell === '') ? '' : row.join(' | '))).filter((line) => line.trim() !== '').join('\n'));

/** Whether two values' tables differ in a way their words don't show: in their rows and columns, or in which cell the words are. */
const tablesDiffer = (a: string[][][], b: string[][][]): boolean => !sameValue(sizes(a), sizes(b)) || (!sameValue(a, b) && sameValue(shown(a), shown(b)));

/**
 * What differs in two values' texts that their words don't show: where links lead, and the formatting.
 * Where the words are the same, also which of them it is on; where they differ, that would be so of
 * every mark after the first changed word.
 */
export function markChanges(a: unknown, b: unknown): { links: boolean; format: boolean } {
  const [x, y] = [textMarks(a), textMarks(b)];
  const of = (spans: Span[]) => (x.text === y.text ? spans : spans.map(({ key }) => key));
  return { links: !sameValue(of(x.links), of(y.links)), format: !sameValue(of(x.format), of(y.format)) || tablesDiffer(x.cells, y.cells) };
}

/** What happened to a field's pictures, its order, its links and its formatting since it was published, one sentence each. */
export function lostLines(draft: unknown, newest: unknown): string[] {
  const images = imageChanges(refsOf(draft).images, refsOf(newest).images);
  const added = images.added.filter(Boolean).length;
  const marks = markChanges(draft, newest);
  return [
    ...(added > 0 ? [count(added, h.addedOne, h.addedMany)] : []),
    ...(images.removed > 0 ? [count(images.removed, h.removedOne, h.removedMany)] : []),
    ...(images.reordered || onlyReordered(draft, newest) ? [h.orderChanged] : []),
    ...(marks.links ? [h.linksChanged] : []),
    ...(marks.format ? [h.formatChanged] : []),
  ];
}

export const lostWarning = (n: number): string => count(n, h.lostWarningOne, h.lostWarningMany);

export const imagesLine = (n: number, onSite: number): string => count(n, h.imagesOne, h.imagesMany).replace('{m}', String(onSite));

export type Missing = { trashed: string | null; gone: string | null };

/** The sentence for `days` that things in the trash are deleted on; null for none. A short month's full stop is the sentence's too: „14. jan. Taktu …“. */
function trashedLine(purges: readonly string[], now: Date, one: string, many: string, manyFrom: string): string | null {
  // A day that has passed (the sweep hasn't deleted it yet) is said as today.
  const at = purges.map((p) => Math.max(new Date(p).getTime(), now.getTime())).sort((a, b) => a - b);
  const days = [...new Set(at.map((ms) => formatDayMonth(new Date(ms))))];
  return days.length === 0 ? null : count(at.length, one, days.length > 1 ? manyFrom : many).replace('{day}.', days[0]!.replace(/\.?$/, '.'));
}

const lines = (...all: (string | null)[]): string | null => all.filter((line) => line !== null).join(' ') || null;

/**
 * What the version refers to that isn't there, each picture, document and entry once. A file whose
 * picture couldn't be shown is there, and isn't counted.
 */
export function missingLines(c: Pick<Compared, 'version' | 'files' | 'entries'>, now: Date): Missing {
  const refs = refsOf(c.version);
  const images = [...new Set(refs.images.map((i) => i.id))].map((id) => c.files[id]);
  const documents = [...new Set(refs.documents)].map((id) => c.files[id]);
  const entries = [...new Set(refs.entries)].map((id) => c.entries[id]);
  const purges = (states: readonly (FileState | EntryState | undefined)[]) => states.flatMap((s) => (s?.state === 'trashed' ? [s.purgeAfter] : []));
  const [goneImages, goneDocuments, goneEntries] = [images, documents, entries].map((states) => (states as (FileState | EntryState | undefined)[]).filter((s) => s?.state === 'gone').length) as [number, number, number];
  return {
    trashed: lines(
      trashedLine(purges(images), now, h.trashedOne, h.trashedMany, h.trashedManyFrom),
      trashedLine(purges(documents), now, h.documentTrashedOne, h.documentTrashedMany, h.documentTrashedManyFrom),
      trashedLine(purges(entries), now, h.entryTrashedOne, h.entryTrashedMany, h.entryTrashedManyFrom),
    ),
    gone: lines(
      goneImages > 0 && goneEntries > 0
        ? h.goneBoth
            .replace('{images}', count(goneImages, h.goneBothImagesOne, h.goneBothImagesMany))
            .replace('{entries}', count(goneEntries, t.entries.summary.one, t.entries.summary.many))
        : goneImages > 0
          ? count(goneImages, h.goneOne, h.goneMany)
          : goneEntries > 0
            ? count(goneEntries, h.entryGoneOne, h.entryGoneMany)
            : null,
      goneDocuments > 0 ? count(goneDocuments, h.documentGoneOne, h.documentGoneMany) : null,
    ),
  };
}

/** For the conflict view, which has no line on formatting: whether two values read the same there and only their tables' shape tells them apart. */
export function onlyTablesDiffer(field: ChangedField, mine: unknown, theirs: unknown): boolean {
  return field.mine === field.theirs && tablesDiffer(textMarks(mine).cells, textMarks(theirs).cells);
}
