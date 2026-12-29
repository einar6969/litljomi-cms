import { z } from 'zod';
import type { FieldKind, FieldRule } from './field-kind.ts';
import { assertFields, assertGuidance, fieldShapes } from './field-set.ts';
import { assertVersioning, upcast, type Transform } from './upcast.ts';

export type AnyFieldKind = FieldKind<any, any>;

export interface TypeDefinition<F extends Record<string, AnyFieldKind>> {
  name: string;
  version: number;
  label: string;
  fields: F;
  /**
   * How an entry is shown in lists: its title, and optionally its picture, `media`, an image field
   * or a list of images (the first one is shown), and its `detail`, one short fact beside the
   * title: a text field, a select (its label) or a list of selects (their labels).
   */
  preview: { title: keyof F & string; media?: keyof F & string; detail?: keyof F & string };
  /**
   * How the type's entries are listed: by a field (a date or datetime field also fills `sort_at`,
   * §4.3), or `'manual'`, in the order editors give them in the entry list (§5.1; A12). A manually
   * ordered type may not have a field named `manual`.
   */
  orderBy: (keyof F & string) | typeof MANUAL_ORDER;
  /** Keyed n: turns data written at version n into data at version n+1 (§5.3). */
  transforms?: Record<number, Transform>;
  /**
   * How the editor groups the form, under headings: each section's label and its fields, in order.
   * For the editor only: it is not part of the content, the schema snapshot or the delivery, so
   * changing it is never a breaking change. Every key must be a field of the type, and none may be
   * in two sections. Fields no section lists follow the last section, without a heading; a type
   * without sections is one untitled section.
   */
  sections?: readonly TypeSection[];
  /**
   * The editor sets the form's fields side by side, in this many columns, where the window has room:
   * for a type whose fields are alike and short. For the editor only, as `sections` is.
   */
  columns?: 2 | 3;
  /**
   * Ways from this form to an image that shows on the same page of the site but belongs to another
   * singleton: after the field `after`, a link with the image's picture that opens its editor. For the
   * editor only; `defineModule` checks that each leads to an image field of a singleton.
   */
  shortcuts?: readonly TypeShortcut[];
  /**
   * Rules across the type's own fields, as data: an end date not before its start, say. The editor
   * says one as a notice under the field it names; none refuses a save or a publication. For the
   * editor only, as `sections` is; every key must be a field of the type (`assertGuidance`).
   */
  rules?: readonly FieldRule[];
}

/** A link from one form to an image field of another singleton (`TypeDefinition.shortcuts`). */
export interface TypeShortcut {
  after: string;
  type: string;
  field: string;
  label: string;
}

/** One heading of the editor's form and the fields under it (`TypeDefinition.sections`). */
export interface TypeSection<K extends string = string> {
  label: string;
  fields: readonly K[];
  /** A line under the heading: where on the site the section's content shows, say. */
  help?: string;
  /** Short fields (and a group's) two and two, where the window has room; the rest take the whole width. */
  columns?: 2;
}

// F defaults to `any`, not `Record<string, AnyFieldKind>`: `keyof F` in `preview` and `orderBy` makes
// F invariant, so a type built with specific field names would not be assignable to the bare
// `ContentType` that projectEntry, generateDeliveryTypes and module manifests take.
export interface ContentType<F extends Record<string, AnyFieldKind> = any> extends TypeDefinition<F> {
  /** Every field optional, types checked, unknown keys stripped. */
  draftValidator(): z.ZodObject<any>;
  /** Required fields enforced, unknown keys stripped. */
  publishValidator(): z.ZodObject<any>;
  /**
   * The `title` and `sort_at` columns. Each is the named field's value when it is a non-empty
   * string and null otherwise, so a non-string field (a number, an image) yields null. `title` is
   * cut to the column's limit (§4.3).
   */
  queryColumns(data: unknown): { title: string | null; sortAt: string | null; detail: string | null };
  /**
   * Data written at `fromVersion`, brought to `version` through the transforms in order (§5.3).
   * The given data is never modified. Throws `UpcastError` on a gap, a newer version or a failing
   * transform.
   */
  upcast(data: unknown, fromVersion: number): unknown;
}

/** `orderBy` of a type whose entries editors put in order (§5.1). */
export const MANUAL_ORDER = 'manual';

/** True when editors put the type's entries in order (`orderBy: 'manual'`, §5.1). */
export const isManuallyOrdered = (type: Pick<TypeDefinition<any>, 'orderBy'>): boolean => type.orderBy === MANUAL_ORDER;

// The limit of drafts.title and revisions.title (§4.3), in characters as the database counts them:
// a list label, so a longer heading is cut here rather than refused on every save and at publish.
const MAX_TITLE_LENGTH = 500;

const cutTitle = (title: string | null): string | null =>
  title !== null && title.length > MAX_TITLE_LENGTH ? Array.from(title).slice(0, MAX_TITLE_LENGTH).join('') : title;

export function defineType<F extends Record<string, AnyFieldKind>>(d: TypeDefinition<F>): ContentType<F> {
  assertFields('defineType', d.fields);
  assertVersioning(d);
  if (d.preview.media !== undefined && mediaPathOf(d.fields, d.preview.media) === null) {
    throw new Error(`defineType: type "${d.name}"'s preview media "${d.preview.media}" is not an image field or a list of images`);
  }
  if (d.preview.detail !== undefined && !isDetailField(d.fields[d.preview.detail])) {
    throw new Error(`defineType: type "${d.name}"'s preview detail "${d.preview.detail}" is not a text field, a select or a list of selects`);
  }
  if (d.orderBy === MANUAL_ORDER && Object.hasOwn(d.fields, MANUAL_ORDER)) {
    throw new Error(`defineType: type "${d.name}" is ordered manually and has a field named "${MANUAL_ORDER}"`);
  }
  assertSections(d.name, d.fields, d.sections);
  assertGuidance(`defineType: type "${d.name}"`, d.fields, d.rules);
  for (const { after, label } of d.shortcuts ?? []) {
    if (!Object.hasOwn(d.fields, after)) throw new Error(`defineType: type "${d.name}" has a shortcut after "${after}", which is not a field`);
    if (typeof label !== 'string' || label.trim() === '') throw new Error(`defineType: type "${d.name}" has a shortcut without a label`);
  }
  const shapes = fieldShapes(d.fields);
  const column = (data: unknown, key: string): string | null => {
    if (typeof data !== 'object' || data === null) return null;
    const v = (data as Record<string, unknown>)[key];
    return typeof v === 'string' && v !== '' ? v : null;
  };
  const orderKind = (d.fields[d.orderBy] as { kind?: string } | undefined)?.kind;
  const datedOrderBy = orderKind === 'date' || orderKind === 'datetime';
  return {
    ...d,
    draftValidator: () => z.object(shapes.draft),
    publishValidator: () => z.object(shapes.publish),
    // `sort_at` is a timestamp column (§4.3): only a date or datetime field can fill it. A type
    // ordered by another kind (the demo `site-info`, by title) saves none, rather than a text value
    // the database refuses, and so does a manually ordered type, whose order is not in the document.
    queryColumns: (data) => ({
      title: cutTitle(column(data, d.preview.title)),
      sortAt: datedOrderBy ? column(data, d.orderBy) : null,
      detail: d.preview.detail === undefined ? null : detailOf(d.fields[d.preview.detail], data, d.preview.detail),
    }),
    upcast: (data, fromVersion) => upcast(d, data, fromVersion),
  };
}

/** Refuses sections with no label, a key that is not a field, or a key in two sections. */
function assertSections(name: string, fields: Record<string, AnyFieldKind>, sections: readonly TypeSection[] | undefined): void {
  if (sections === undefined) return;
  if (!Array.isArray(sections)) throw new Error(`defineType: type "${name}"'s sections must be an array`);
  const seen = new Set<string>();
  for (const section of sections) {
    if (typeof section?.label !== 'string' || section.label.trim() === '') throw new Error(`defineType: type "${name}" has a section without a label`);
    if (section.help !== undefined && (typeof section.help !== 'string' || section.help.trim() === '')) throw new Error(`defineType: type "${name}"'s section "${section.label}" has an empty help`);
    if (section.columns !== undefined && section.columns !== 2) throw new Error(`defineType: type "${name}"'s section "${section.label}" can only have 2 columns`);
    if (!Array.isArray(section.fields)) throw new Error(`defineType: type "${name}"'s section "${section.label}" has no list of fields`);
    for (const key of section.fields) {
      if (!Object.hasOwn(fields, key)) throw new Error(`defineType: type "${name}"'s section "${section.label}" names "${key}", which is not a field`);
      if (seen.has(key)) throw new Error(`defineType: type "${name}" lists field "${key}" in two sections`);
      seen.add(key);
    }
  }
}

/** The most characters of cms.drafts.preview_detail (20261213020000_preview_detail). */
export const MAX_DETAIL_LENGTH = 300;

type DetailField = { kind?: string; options?: readonly { value: string; label: string }[]; of?: DetailField };

function isDetailField(field: unknown): boolean {
  const f = field as DetailField | undefined;
  return f?.kind === 'text' || f?.kind === 'select' || (f?.kind === 'list' && f.of?.kind === 'select');
}

/**
 * A draft's list detail (`preview.detail`), as cms.drafts.preview_detail stores it: a text field's
 * value, trimmed; a select's label; a list of selects' labels, joined by „, “. An unknown value
 * is left out, and nothing at all is null. Cut to MAX_DETAIL_LENGTH characters.
 */
function detailOf(field: unknown, data: unknown, key: string): string | null {
  const f = field as DetailField;
  const value = typeof data === 'object' && data !== null ? (data as Record<string, unknown>)[key] : undefined;
  const label = (v: unknown): string | null => (typeof v === 'string' ? (f.options ?? f.of?.options ?? []).find((o) => o.value === v)?.label ?? null : null);
  let text: string | null = null;
  if (f.kind === 'text') text = typeof value === 'string' ? value.trim() : null;
  else if (f.kind === 'select') text = label(value);
  else if (Array.isArray(value)) {
    const labels = value.map((item) => label((item as { value?: unknown } | null)?.value)).filter((l): l is string => l !== null);
    text = labels.join(', ');
  }
  if (!text) return null;
  return text.length > MAX_DETAIL_LENGTH ? Array.from(text).slice(0, MAX_DETAIL_LENGTH).join('') : text;
}

/**
 * Where a field's picture is in a document, as the database's reference paths write it
 * (cms.draft_refs.path, private.extract_refs): `$."image"` for an image field, `$."images"[0]."value"`
 * for the first item of a list of images. Null for any other field. Keys are [A-Za-z0-9_-] only, so
 * quoting them needs no escapes.
 */
function mediaPathOf(fields: Record<string, AnyFieldKind>, key: string): string | null {
  const field = fields[key] as { kind?: string; of?: { kind?: string } } | undefined;
  if (field?.kind === 'image') return `$."${key}"`;
  if (field?.kind === 'list' && field.of?.kind === 'image') return `$."${key}"[0]."value"`;
  return null;
}

/** The reference path of one of a type's image fields (`TypeShortcut`), or null when the field is no image. */
export function imageFieldPath(type: Pick<TypeDefinition<Record<string, AnyFieldKind>>, 'fields'>, key: string): string | null {
  return mediaPathOf(type.fields, key);
}

/** The reference path of a type's list picture (`preview.media`), or null when it has none. */
export function previewMediaPath(type: Pick<TypeDefinition<Record<string, AnyFieldKind>>, 'fields' | 'preview'>): string | null {
  return type.preview.media === undefined ? null : mediaPathOf(type.fields, type.preview.media);
}
