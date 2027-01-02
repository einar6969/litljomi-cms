import type { z } from 'zod';
import type { ProjectionContext } from './projection.ts';

/** A component of the site's own that a rich-text field may name („Innskot“, decision 122.4). */
export interface RichTextComponentOption {
  /** What is stored and delivered, and the site maps to its component: lower case, digits and `-`. Never reused for another. */
  name: string;
  /** What the editor calls it, a whole phrase („Verðþróun, línurit“). */
  label: string;
  /** The choices the editor has, where the component has any; one of them is then always chosen. */
  choices?: readonly { value: string; label: string }[];
}

export interface FieldOptionOverrides {
  label?: string;
  required?: boolean;
  /** Rich text only: the editor can insert images from the library (`richText`'s `images`). */
  images?: boolean;
  /** Rich text only: the text may link to PDFs of the library (`richText`'s `documents`). */
  documents?: boolean;
  /** Rich text only: inline code (`richText`'s `code`). */
  code?: boolean;
  /** Rich text only: tables (`richText`'s `tables`). */
  tables?: boolean;
  /** Rich text only: the components the site draws (`richText`'s `components`). */
  components?: readonly RichTextComponentOption[];
  /** Images only: the field takes SVG files too (`image`'s `svg`). */
  svg?: boolean;
  /** Help text the editor shows with the field (`FieldKind.help`). */
  help?: string;
  /** Help that stands only while a sibling field holds a value (`FieldKind.helpWhen`). */
  helpWhen?: readonly HelpWhen[];
  /** Whether a copied entry asks the editor to look the value over (`FieldDisplayOptions.confirmOnCopy`). */
  confirmOnCopy?: boolean;
}

/**
 * One line of help that applies only when it applies: it stands while a sibling field holds a value.
 * Data, never a function: the editor's form runs in the browser, and functions do not cross to it.
 */
export interface HelpWhen {
  /** A sibling: another field of the same object (the entry, a group, a list item that is a group). */
  field: string;
  /** The sibling's stored value the line is for: a select's value, a text, a number, or yes or no. */
  equals: string | number | boolean;
  /** The line, whole, in the tenant's language. */
  help: string;
}

/**
 * What every field kind takes to guide the editor: copy, like `label`, so it is in neither the
 * content, the schema snapshot nor the site's types, and changes without a version bump.
 */
export interface FieldDisplayOptions {
  /** A line of help under the field. Written only where an editor could plausibly hesitate. */
  help?: string;
  /** Lines of help that stand only while a sibling field holds a value. */
  helpWhen?: readonly HelpWhen[];
  /**
   * In a copied entry the editor is asked to look over every date, number and rich text, and the title.
   * `true` adds this field (a price written as text, a link to book); `false` leaves it out, with all it holds.
   */
  confirmOnCopy?: boolean;
}

/**
 * A rule across two fields of one object (a type's, a group's), as data. The editor says it as a
 * notice under `field`; it refuses nothing, neither a save nor a publication, and is in neither the
 * content, the schema snapshot nor the site's types.
 * `notBefore`: `field` (a date or a date and time) should not be earlier than `other`, a field of the same kind.
 */
export type FieldRule = { kind: 'notBefore'; field: string; other: string };

const blankText = (s: unknown): boolean => typeof s !== 'string' || s.trim() === '';

/**
 * The display options of a field as its kind carries them (`FieldKind.help`, `helpWhen`, `confirmOnCopy`): each only
 * when given, so a field without them is exactly what it was before they existed. Every field
 * factory spreads this into its kind. Refuses a conditional line without its sibling, its value or
 * its words; whether the sibling exists is checked where the fields meet (`assertGuidance`).
 */
export function displayOf(kind: string, o: FieldDisplayOptions): Pick<FieldKind<unknown, unknown>, 'help' | 'helpWhen' | 'confirmOnCopy'> {
  const out: Pick<FieldKind<unknown, unknown>, 'help' | 'helpWhen' | 'confirmOnCopy'> = {};
  if (o.help !== undefined && typeof o.help !== 'string') throw new Error(`${kind}: help must be text`);
  if (!blankText(o.help)) out.help = o.help;
  if (o.helpWhen !== undefined) {
    if (!Array.isArray(o.helpWhen)) throw new Error(`${kind}: helpWhen must be a list`);
    for (const line of o.helpWhen as readonly HelpWhen[]) {
      if (blankText(line?.field)) throw new Error(`${kind}: a helpWhen line names no field`);
      if (!['string', 'number', 'boolean'].includes(typeof line.equals)) throw new Error(`${kind}: helpWhen on "${line.field}" needs a text, a number or true or false to equal`);
      if (blankText(line.help)) throw new Error(`${kind}: helpWhen on "${line.field}" has no help`);
    }
    if (o.helpWhen.length > 0) out.helpWhen = Object.freeze(o.helpWhen.map(({ field, equals, help }) => Object.freeze({ field, equals, help })));
  }
  if (o.confirmOnCopy !== undefined) {
    if (typeof o.confirmOnCopy !== 'boolean') throw new Error(`${kind}: confirmOnCopy must be true or false`);
    out.confirmOnCopy = o.confirmOnCopy;
  }
  return out;
}

export interface FieldKind<TStored, TProjected> {
  kind: string;
  label: string;
  required: boolean;
  /**
   * Help text the editor shows under the field, in the tenant's language: copy, like `label`, so it
   * is neither in the schema snapshot nor in the site's types. Every kind takes it (`displayOf`).
   */
  help?: string;
  /** Help that stands only while a sibling field holds a value; checked where the fields meet. */
  helpWhen?: readonly HelpWhen[];
  /** Whether a copied entry asks the editor to look the value over; absent: by the kind (dates, numbers, rich text). */
  confirmOnCopy?: boolean;
  /** Lenient: types checked, empty allowed. */
  draftSchema(): z.ZodType<TStored | null | undefined>;
  /** Strict: required fields enforced. */
  publishSchema(): z.ZodType<TStored>;
  project(value: TStored | null | undefined, ctx: ProjectionContext): TProjected | null;
  tsType(): string;
  /** Returns a copy with a different label and/or required flag (used by `extendType`). */
  withOptions(o: FieldOptionOverrides): FieldKind<TStored, TProjected>;
}

/**
 * Shared schema plumbing: `base` validates a present value; draft allows null/undefined;
 * publish requires a value when `required`, otherwise allows null/undefined.
 */
export function draftOf<T>(base: z.ZodType<T>): z.ZodType<T | null | undefined> {
  return base.nullish() as z.ZodType<T | null | undefined>;
}

export function publishOf<T>(base: z.ZodType<T>, required: boolean): z.ZodType<T> {
  return (required ? base : base.nullish()) as z.ZodType<T>;
}

export function definedOnly<T extends object>(x: T): Partial<T> {
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as Partial<T>;
}
