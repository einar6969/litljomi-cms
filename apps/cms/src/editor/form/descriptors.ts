import type { RichTextComponentOption, AnyFieldKind, ContentType, FieldRule, HelpWhen, ImageFrame, ImageSlot, ListView, ListWords, TextFormat, TextTarget } from '@litljomi/cms-schema';

/** One choice of a `select` field, as the form shows and stores it. */
export type SelectChoice = { value: string; label: string };

/**
 * What the form needs to know about one field of a content type. A content type holds functions,
 * which cannot cross from a server component to a client one, so the page passes these.
 */
export type FieldDescriptor = {
  key: string;
  kind: string;
  label: string;
  required: boolean;
  /** Help text the module gives the field (`FieldKind.help`); present only when it has one. */
  help?: string;
  /** Help that stands only while a sibling field holds a value (`FieldKind.helpWhen`); present only when it has any. */
  helpWhen?: HelpWhen[];
  /** Whether a copied entry asks to have the value looked over, where the module says (`FieldKind.confirmOnCopy`). */
  confirmOnCopy?: boolean;
  /** A text field's longest length on publish (a draft keeps more), a number field's largest value, or a list's most items. */
  max?: number;
  /** A text field: what it holds, where a value that looks wrong gets a notice (WR-06). */
  format?: TextFormat;
  /** A text field: a length to aim for (WR-03). */
  target?: TextTarget;
  /**
   * The rules across fields that are said at this field (`TypeDefinition.rules`, a group's `rules`),
   * each with the other field's label, for the notice (WR-06). Present only when there are any.
   */
  rules?: { kind: FieldRule['kind']; other: string; otherLabel: string }[];
  multiline?: boolean;
  /** A number field's smallest value, or a list's fewest items on publish. */
  min?: number;
  /** A number field takes whole numbers only. */
  integer?: boolean;
  /** A select field's choices, in display order. */
  options?: SelectChoice[];
  /** The content types a reference field may point to. */
  to?: string[];
  /** A list's item field (M2-15). */
  of?: FieldDescriptor;
  /** A group's nested fields, in order (M2-15). */
  fields?: FieldDescriptor[];
  /** A video field's still image: required on publish, or optional (A11). */
  still?: 'required' | 'optional';
  /** A rich-text field whose editor can insert images from the library; present only when on. */
  images?: true;
  /** A rich-text field whose text may link to PDFs of the library (LB-32); present only when on. */
  documents?: true;
  /** A rich-text field's inline code, tables and components (decision 122.4); each present only when on. */
  code?: true;
  tables?: true;
  components?: RichTextComponentOption[];
  /**
   * A rich-text field: the content types a link in its text may lead to, which are the tenant's types
   * with a page of their own on the site (WR-02). Present only when there are any.
   */
  links?: string[];
  /** How a list shows its items: the module's `view`, else the one made for its kind of item (`defaultView`); absent for boxes. */
  view?: ListView;
  firstLabel?: string;
  /** What a list of cards, or a single reference, says of the entries chosen, in the module's words. */
  words?: ListWords;
  /** What a list says while it holds nothing, in the module's words. */
  empty?: string;
  /** The smallest picture that looks right in an image field's place, in pixels of the file (MD-13). */
  minWidth?: number;
  minHeight?: number;
  /** An image field that takes SVGs too (decision 122.7); present only when on. */
  svg?: true;
  /** The shapes the site cuts an image to, the main one first; present only when the field has them. */
  frames?: readonly ImageFrame[];
  /** An image's fixed place on the site, shown as a card; present only when the field has one. */
  slot?: ImageSlot;
};

const isChoice = (x: unknown): x is SelectChoice =>
  typeof x === 'object' && x !== null && typeof (x as SelectChoice).value === 'string' && typeof (x as SelectChoice).label === 'string';

const isKind = (x: unknown): x is AnyFieldKind =>
  typeof x === 'object' && x !== null && typeof (x as AnyFieldKind).kind === 'string' && typeof (x as AnyFieldKind).label === 'string';

/** Whether a content type has a list picture (`preview.media`). */
type HasPicture = (type: string) => boolean;

/** What the fields are told of the tenant's other types: which have a list picture, and which a page of their own. */
type Types = { hasPicture: HasPicture; linkable: readonly string[] };

/**
 * How a list shows its items when its module names no `view`: images as a gallery, one-line texts as
 * lines, and references as cards where every type they may lead to has a picture. Any other list
 * shows each item in a box of its own.
 */
function defaultView(of: unknown, hasPicture: HasPicture): ListView | undefined {
  const { kind, multiline, to } = (of ?? {}) as { kind?: string; multiline?: boolean; to?: readonly string[] };
  if (kind === 'image') return 'gallery';
  if (kind === 'text' && multiline !== true) return 'lines';
  if (kind === 'reference' && to !== undefined && to.length > 0 && to.every(hasPicture)) return 'cards';
  return undefined;
}

/** The descriptor of one field, nested fields included (a list's item field, a group's fields). */
function describeField(key: string, field: AnyFieldKind, types: Types, around: Around = NOTHING_AROUND): FieldDescriptor {
  const { hasPicture, linkable } = types;
  // Kind-specific options: `max` on text, number and list fields, `multiline` on text, `min` on
  // number and list, `integer` on number, `options` on select, `to` on reference, `of` on list,
  // `fields` on group, `still` on video, and a rich text's own options. Each is passed only
  // when the field has it. `links` is not the field's own: every rich text of the tenant gets it.
  const { max, multiline, min, integer, options, to, of, fields, still, images, documents, code, tables, components, view: named, firstLabel, words, frames, slot, format, target, minWidth, minHeight, svg, empty, rules: own } = field as {
    max?: unknown;
    multiline?: unknown;
    min?: unknown;
    integer?: unknown;
    options?: unknown;
    to?: unknown;
    of?: unknown;
    fields?: unknown;
    still?: unknown;
    images?: unknown;
    documents?: unknown;
    code?: unknown;
    tables?: unknown;
    components?: readonly RichTextComponentOption[];
    view?: ListView;
    firstLabel?: string;
    words?: ListWords;
    frames?: readonly ImageFrame[];
    slot?: ImageSlot;
    format?: TextFormat;
    target?: TextTarget;
    minWidth?: unknown;
    minHeight?: unknown;
    svg?: unknown;
    empty?: unknown;
    rules?: readonly FieldRule[];
  };
  const rules = around.rules.filter((rule) => rule.field === key).map((rule) => ({ kind: rule.kind, other: rule.other, otherLabel: around.labels[rule.other] ?? rule.other }));
  const view = field.kind === 'list' ? (named ?? defaultView(of, hasPicture)) : undefined;
  return {
    key,
    kind: field.kind,
    label: field.label,
    required: field.required,
    // Only when given: a field without help is described exactly as before it existed.
    ...(typeof field.help === 'string' && field.help !== '' ? { help: field.help } : {}),
    // Plain copies, as for the choices below.
    ...(field.helpWhen && field.helpWhen.length > 0 ? { helpWhen: field.helpWhen.map(({ field: sibling, equals, help }) => ({ field: sibling, equals, help })) } : {}),
    ...(typeof field.confirmOnCopy === 'boolean' ? { confirmOnCopy: field.confirmOnCopy } : {}),
    ...(field.kind === 'text' && format ? { format } : {}),
    ...(field.kind === 'text' && target ? { target: { ...target } } : {}),
    ...(rules.length > 0 ? { rules } : {}),
    ...(typeof max === 'number' ? { max } : {}),
    ...(typeof multiline === 'boolean' ? { multiline } : {}),
    ...(typeof min === 'number' ? { min } : {}),
    ...(typeof integer === 'boolean' ? { integer } : {}),
    // Plain copies: the kind's options are frozen objects, and only plain data crosses to the client.
    ...(Array.isArray(options) ? { options: options.filter(isChoice).map(({ value, label }) => ({ value, label })) } : {}),
    ...(field.kind === 'reference' && Array.isArray(to) ? { to: to.filter((x): x is string => typeof x === 'string') } : {}),
    // On publish a list refuses an empty item whatever its item field's own flag, so each item is
    // marked required.
    ...(field.kind === 'list' && isKind(of) ? { of: { ...describeField(key, of, types), required: true } } : {}),
    ...(field.kind === 'group' && typeof fields === 'object' && fields !== null ? { fields: describeFieldSet(fields as Record<string, AnyFieldKind>, types, own) } : {}),
    ...(field.kind === 'video' ? { still: still === 'required' ? ('required' as const) : ('optional' as const) } : {}),
    // Only when on: a rich-text field without the option is described exactly as before it existed.
    ...(field.kind === 'richText' && images === true ? { images: true as const } : {}),
    ...(field.kind === 'richText' && documents === true ? { documents: true as const } : {}),
    ...(field.kind === 'richText' && code === true ? { code: true as const } : {}),
    ...(field.kind === 'richText' && tables === true ? { tables: true as const } : {}),
    ...(field.kind === 'richText' && components ? { components: components.map(({ name, label, choices }) => ({ name, label, ...(choices ? { choices: choices.map((c) => ({ value: c.value, label: c.label })) } : {}) })) } : {}),
    ...(field.kind === 'richText' && linkable.length > 0 ? { links: [...linkable] } : {}),
    ...(view ? { view } : {}),
    ...(field.kind === 'list' && firstLabel ? { firstLabel } : {}),
    ...((field.kind === 'list' || field.kind === 'reference') && words ? { words: { ...words } } : {}),
    ...(field.kind === 'list' && typeof empty === 'string' && empty !== '' ? { empty } : {}),
    ...(field.kind === 'image' && typeof minWidth === 'number' ? { minWidth } : {}),
    ...(field.kind === 'image' && typeof minHeight === 'number' ? { minHeight } : {}),
    ...(field.kind === 'image' && svg === true ? { svg: true as const } : {}),
    ...(field.kind === 'image' && frames ? { frames: frames.map(({ label, width, height }) => ({ label, width, height })) } : {}),
    ...(field.kind === 'image' && slot ? { slot: { ...slot } } : {}),
  };
}

/** What a field is told of the set it is in: the rules across its fields, and each field's label. */
type Around = { rules: readonly FieldRule[]; labels: Record<string, string> };
const NOTHING_AROUND: Around = { rules: [], labels: {} };

/** A set of fields (a type's, a group's) with the rules across them: each rule goes to the field it is said at. */
function describeFieldSet(fields: Record<string, AnyFieldKind>, types: Types, rules: readonly FieldRule[] = []): FieldDescriptor[] {
  const around: Around = { rules, labels: Object.fromEntries(Object.entries<AnyFieldKind>(fields).map(([key, field]) => [key, field.label])) };
  return Object.entries<AnyFieldKind>(fields).map(([key, field]) => describeField(key, field, types, around));
}

/**
 * The type's fields for the form. `hasPicture` speaks for the module's types: lists of references are
 * shown as cards by it. `linkable`: the types whose entries a link in a text may lead to
 * (`linkableTypes`); without any, no rich text offers such a link.
 */
export function describeFields(type: ContentType, hasPicture: HasPicture = () => false, linkable: readonly string[] = []): FieldDescriptor[] {
  return describeFieldSet(type.fields, { hasPicture, linkable }, type.rules);
}

/** One part of the entry form: its heading (null: none) and the keys of its fields, in order. */
export type FormSection = { label: string | null; keys: string[]; help?: string; columns?: 2 };

/**
 * The form's parts from the type's `sections`, without `titleKey` (the title is the form's heading):
 * each section with its fields, then the fields no section names, in the type's order, under no
 * heading. A type without sections is one part with no heading. A section left empty is dropped.
 */
export function formSections(type: Pick<ContentType, 'fields' | 'sections'>, titleKey: string): FormSection[] {
  const listed = new Set((type.sections ?? []).flatMap((s) => s.fields));
  const parts: FormSection[] = (type.sections ?? []).map(({ label, fields, help, columns }) => ({
    label,
    keys: fields.filter((k) => k !== titleKey),
    ...(help ? { help } : {}),
    ...(columns ? { columns } : {}),
  }));
  const rest = Object.keys(type.fields).filter((k) => k !== titleKey && !listed.has(k));
  if (rest.length > 0) parts.push({ label: null, keys: rest });
  return parts.filter((p) => p.keys.length > 0);
}
