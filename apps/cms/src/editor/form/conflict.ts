import type { RichTextComponentOption } from '@litljomi/cms-schema';
import { richTextDocSchema, toPlainText, type RichTextComponent, type RichTextDoc, type RichTextTopBlock } from '@litljomi/rich-text';
import { t } from '@/i18n/is';
import type { FieldDescriptor } from './descriptors';

/** One field whose value differs between the editor's version and the newer one (M2-11). */
export type ChangedField = { key: string; label: string; mine: string; theirs: string };

const MAX_LENGTH = 300;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** JSON with object keys sorted, so two values compare equal whatever their key order. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    isObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v,
  ) ?? 'undefined';
}

/** Whether two stored values are the same, whatever their objects' key order. */
export const sameValue = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/**
 * A digest of a value by the same terms: two values `sameValue` calls the same have the same one. 64 bits,
 * and at once: a page that is being left can't wait for `crypto.subtle`. It is no secret and no signature.
 */
export function digestOf(value: unknown): string {
  const text = canonical(value);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    a = Math.imul(a ^ unit, 0x9e3779b1);
    b = Math.imul(b ^ unit, 0x5f356495);
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) ^ Math.imul(b ^ (b >>> 13), 0xc2b2ae35);
  b = Math.imul(b ^ (b >>> 16), 0x85ebca6b) ^ Math.imul(a ^ (a >>> 13), 0xc2b2ae35);
  return [a, b].map((half) => (half >>> 0).toString(16).padStart(8, '0')).join('');
}

/** A video field's stored value (A11): exactly `{ url, title, still }`. */
const isVideo = (value: Record<string, unknown>): value is { url: string; title: string; still: Record<string, unknown> | null } =>
  Object.keys(value).length === 3 &&
  typeof value.url === 'string' &&
  typeof value.title === 'string' &&
  (value.still === null || isObject(value.still));

const shortId = (ref: unknown) => (typeof ref === 'string' ? ref.slice(0, 8) : '');

/** A list field's stored items, `[{ _key, value }]` (M2-15): the key is the form's, never the editor's. */
const isListItems = (value: unknown[]): value is { _key: string; value: unknown }[] =>
  value.every((item) => isObject(item) && typeof item._key === 'string' && 'value' in item);

/** The components the fields under `field` may name, for their labels: one label a name, as one module declares them. */
export function componentsOf(field: FieldDescriptor): readonly RichTextComponentOption[] {
  return [...(field.components ?? []), ...(field.of ? componentsOf(field.of) : []), ...(field.fields ?? []).flatMap(componentsOf)];
}

/** „[Innskot: Verðþróun, Breitt]“: a component has no words of its own, so a comparison says which it is. One that isn't declared goes by its stored name. */
export function componentInWords({ name, choice }: RichTextComponent['attrs'], declared: readonly RichTextComponentOption[]): string {
  const component = declared.find((c) => c.name === name);
  const chosen = choice === undefined ? null : (component?.choices?.find((c) => c.value === choice)?.label ?? choice);
  return `[${t.editor.richText.component}: ${[component?.label ?? name, chosen].filter((part) => part !== null).join(', ')}]`;
}

/**
 * A text in words, block by block as `toPlainText` gives it, with each image where it stands (MD-06):
 * a line as an image field is described, and its caption named on a line under it. Without them a
 * change to an image, its alt text or its caption would show as a changed field with the same words
 * on both sides.
 */
function describeText(doc: RichTextDoc, components: readonly RichTextComponentOption[]): string {
  const blocks = (all: readonly RichTextTopBlock[], separator: string): string => all.map(block).filter((text) => text !== '').join(separator);
  const block = (b: RichTextTopBlock): string => {
    switch (b.type) {
      case 'image': {
        const image = describe({ ...b.attrs.asset, alt: b.attrs.alt });
        return b.attrs.caption ? `${image}\n${t.editor.caption.label}: ${b.attrs.caption}` : image;
      }
      case 'bulletList':
      case 'orderedList':
        return b.content.map((item) => blocks(item.content, '\n')).join('\n');
      case 'blockquote':
        return blocks(b.content, '\n\n');
      default:
        return toPlainText({ type: 'doc', content: [b] }, (attrs) => componentInWords(attrs, components));
    }
  };
  return blocks(doc.content, '\n\n');
}

/**
 * `nested`: the value is inside a list item or a group, where a list is one line ("a; b"); a list
 * field of its own has a numbered line per item.
 */
function describe(value: unknown, nested = false, components: readonly RichTextComponentOption[] = []): string {
  if (value === undefined || value === null || value === '') return t.editor.resolve.empty;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? t.editor.resolve.yes : t.editor.resolve.no;
  if (Array.isArray(value)) {
    if (value.length === 0) return t.editor.resolve.empty;
    if (isListItems(value)) {
      const items = value.map((item) => describe(item.value, true, components));
      return nested ? items.join('; ') : items.map((text, i) => `${i + 1}. ${text}`).join('\n');
    }
    return value.map((v) => describe(v, true, components)).join('; ');
  }
  if (!isObject(value)) return t.editor.resolve.empty;
  if (value.type === 'doc') {
    const doc = richTextDocSchema.safeParse(value);
    return doc.success ? describeText(doc.data, components) || t.editor.resolve.empty : canonical(value);
  }
  if (value._kind === 'asset') {
    const image = `${t.editor.resolve.image} ${shortId(value._ref)}`;
    return typeof value.alt === 'string' && value.alt !== '' ? `${image}: ${value.alt}` : image;
  }
  if (value._kind === 'entry') return `${t.editor.resolve.entry} ${shortId(value._ref)}`;
  if (isVideo(value)) {
    const parts = [value.title, value.url].filter((s) => s !== '');
    if (value.still !== null) parts.push(describe(value.still));
    return `${t.editor.resolve.video}: ${parts.length === 0 ? t.editor.resolve.empty : parts.join(', ')}`;
  }
  if (typeof value.href === 'string') return value.href;
  if (isObject(value.entry)) return describe(value.entry, true);
  const parts = Object.entries(value)
    .filter(([key, v]) => key !== '_key' && v !== undefined)
    .map(([, v]) => v);
  return parts.length === 0 ? t.editor.resolve.empty : parts.map((v) => describe(v, true, components)).join('; ');
}

const cut = (text: string, from: number): string => {
  if (text.length <= MAX_LENGTH) return text;
  if (from === 0) return `${text.slice(0, MAX_LENGTH)}…`;
  const part = text.slice(from, from + MAX_LENGTH);
  return `…${part}${from + MAX_LENGTH < text.length ? '…' : ''}`;
};

/**
 * A short, readable text of a field value for the conflict view: rich text by its text, with its
 * images and their captions where they stand, an image by its asset (first eight characters of its
 * id) and alt, a video by its title, address and still, a group by its values, a list by its items'
 * values, one numbered line each.
 */
export function describeValue(value: unknown): string {
  return cut(describe(value), 0);
}

/**
 * Both sides' texts, each cut to MAX_LENGTH characters. When the cut would make two different texts
 * read the same, both are cut from a little before the first place they differ (probe §14, 8).
 */
function describePair(mine: unknown, theirs: unknown, components: readonly RichTextComponentOption[]): { mine: string; theirs: string } {
  const a = describe(mine, false, components);
  const b = describe(theirs, false, components);
  if (cut(a, 0) !== cut(b, 0) || a === b) return { mine: cut(a, 0), theirs: cut(b, 0) };
  let first = 0;
  while (first < a.length && first < b.length && a[first] === b[first]) first += 1;
  const from = Math.max(0, first - 40);
  return { mine: cut(a, from), theirs: cut(b, from) };
}

/**
 * The form's fields whose values differ between `mine` and `theirs`, in the form's order. Every
 * such field is shown, whoever changed it, so "keep mine" overwrites nothing the editor has not seen.
 */
export function changedFields(fields: FieldDescriptor[], mine: Record<string, unknown>, theirs: Record<string, unknown>): ChangedField[] {
  return fields
    .filter((f) => !sameValue(mine[f.key], theirs[f.key]))
    .map((f) => ({ key: f.key, label: f.label, ...describePair(mine[f.key], theirs[f.key], componentsOf(f)) }));
}
