import { z } from 'zod';
import { canonicalHref } from './safe-url.ts';

// v1 rich-text document (spec §5.4), with the three additions of decision 122.4: inline code, a
// table and a component („Innskot“), each of which a field takes on publish only with its option. References inside JSON are `{ _ref, _kind }` (§4.3).
// The shapes are strict: an unknown node, mark or attribute is rejected, never stripped.

export type RichTextMark =
  | { type: 'bold' }
  | { type: 'italic' }
  | { type: 'code' }
  | {
      type: 'link';
      attrs:
        | { href: string; entry?: undefined; asset?: undefined }
        | { entry: { _ref: string; _kind: 'entry' }; href?: undefined; asset?: undefined }
        | { asset: { _ref: string; _kind: 'asset' }; href?: undefined; entry?: undefined };
    };

export type RichTextInline =
  | { type: 'text'; text: string; marks?: RichTextMark[] }
  | { type: 'hardBreak' };

export type RichTextBlock =
  | { type: 'paragraph'; content?: RichTextInline[] }
  | { type: 'heading'; attrs: { level: 2 | 3 }; content?: RichTextInline[] }
  | { type: 'bulletList'; content: RichTextListItem[] }
  | { type: 'orderedList'; attrs?: { start?: number | undefined; type?: null | undefined }; content: RichTextListItem[] }
  | { type: 'blockquote'; content: RichTextBlock[] }
  | {
      type: 'image';
      attrs: { asset: { _ref: string; _kind: 'asset' }; alt: string; caption?: string | undefined; decorative?: true | undefined };
    };

export interface RichTextListItem {
  type: 'listItem';
  content: RichTextBlock[];
}

/** One cell: one line of text, with its marks. Without `content` it is empty. */
export interface RichTextTableCell {
  type: 'tableCell';
  content?: Extract<RichTextInline, { type: 'text' }>[];
}

/**
 * A standard table (decision 122.4). Its headings are properties of the whole table, so none can
 * stand in the middle of it, and nothing merges cells or sets a width or a colour. `caption` may be
 * empty in a draft; publishing requires it.
 */
export interface RichTextTable {
  type: 'table';
  attrs: { caption: string; headingRow: boolean; headingColumn: boolean };
  content: { type: 'tableRow'; content: RichTextTableCell[] }[];
}

/** „Innskot“ (decision 122.4): the name of a component the site draws, and a choice from the module's list. */
export interface RichTextComponent {
  type: 'component';
  attrs: { name: string; choice?: string | undefined };
}

/** What stands directly in the document: a table and a component are never inside a list or a quote. */
export type RichTextTopBlock = RichTextBlock | RichTextTable | RichTextComponent;

export interface RichTextDoc {
  type: 'doc';
  content: RichTextTopBlock[];
}

/** The bounds of a table. Loosening them later is free; tightening them is not. */
export const RICH_TEXT_TABLE_MAX_COLUMNS = 12;
export const RICH_TEXT_TABLE_MAX_ROWS = 100;
export const RICH_TEXT_TABLE_MAX_CAPTION = 300;

/** A component's name, or a choice's value: a plain lower-case identifier. A name starts with a letter. */
export const COMPONENT_NAME = /^[a-z][a-z0-9-]{0,63}$/;
export const COMPONENT_CHOICE = /^[a-z0-9][a-z0-9-]{0,63}$/;

// A link's href follows the one rule in safe-url.ts (`canonicalHref`), which the schema package's
// link field imports too. A valid href is stored in its canonical form, so consumers can classify
// it by prefix (upper-case schemes, tabs and newlines are removed; a path's dot segments are
// resolved and its non-ASCII characters percent-encoded).
const HREF_MESSAGE = 'href must be https:, http: or mailto: without credentials, or a path on the site that starts with one /';
const hrefSchema = z.string().transform((s, ctx) => {
  const href = canonicalHref(s);
  if (href !== null) return href;
  ctx.addIssue({ code: 'custom', message: HREF_MESSAGE });
  return z.NEVER;
});

/**
 * A reference id: the canonical lowercase hyphenated UUID (8-4-4-4-12), nothing else, so every
 * layer (database, packages/schema, packages/rich-text) rejects the same references (decision 25).
 * Upper case, braces, unhyphenated forms and non-strings are rejected.
 */
export const canonicalUuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

const ref = <K extends 'entry' | 'asset'>(kind: K) =>
  z.strictObject({ _ref: canonicalUuid, _kind: z.literal(kind) });

// Tiptap's JSON carries unset attributes as `undefined`; they vanish when serialised.
const unset = z.undefined().optional();

const markSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('bold') }),
  z.strictObject({ type: z.literal('italic') }),
  z.strictObject({ type: z.literal('code') }),
  z.strictObject({
    type: z.literal('link'),
    attrs: z.union([
      z.strictObject({ href: hrefSchema, entry: unset, asset: unset }),
      z.strictObject({ entry: ref('entry'), href: unset, asset: unset }),
      // A link to a file of the library (a PDF): only in a field whose `documents` option is on,
      // which the schema package's rich-text field checks on publish.
      z.strictObject({ asset: ref('asset'), href: unset, entry: unset }),
    ]),
  }),
]);

// Code is literal text: beside it only a link, whose words may be code.
const marksSchema = z
  .array(markSchema)
  .refine((marks) => !marks.some((m) => m.type === 'code') || marks.every((m) => m.type === 'code' || m.type === 'link'), 'code is combined with a link only');

/**
 * One of several kinds of node, chosen by its `type` before it is looked into: a union tries every kind
 * in turn, which reads a large table once for each. It accepts, gives back and refuses exactly as
 * `z.union` of the same kinds does, with its codes and places, which a refused publish is told by:
 * - what only a rule of the right kind refuses (code that is bold, a table with uneven rows) is reported
 *   where it is, and the node is given on as it was read, so that the field's own checks see it too and
 *   report what they have against it (bold code in a field without `code` is two issues);
 * - anything else is one issue at the node itself, and the field's own checks are then not run.
 */
function nodeOf<T>(kinds: Record<string, z.ZodType>): z.ZodType<T> {
  const byType = new Map(Object.entries(kinds));
  return z.unknown().transform((node, ctx) => {
    const type: unknown = typeof node === 'object' && node !== null ? (node as { type?: unknown }).type : undefined;
    const kind = typeof type === 'string' ? byType.get(type) : undefined;
    const read = kind?._zod.run({ value: node, issues: [] }, { async: false }) as z.core.ParsePayload | undefined;
    if (read?.issues.length === 0) return read.value;
    // `continue`: Zod's own sign that the shape was right and a rule on it was not met.
    if (read?.issues.every((issue) => issue.continue === true)) {
      ctx.issues.push(...read.issues);
      return read.value;
    }
    ctx.issues.push({ code: 'invalid_union', errors: [], input: node, inst: INVALID_NODE });
    return z.NEVER;
  }) as unknown as z.ZodType<T>;
}
const INVALID_NODE = z.union([z.never()]);

const inlineSchema = nodeOf<RichTextInline>({
  text: z.strictObject({ type: z.literal('text'), text: z.string().min(1), marks: marksSchema.optional() }),
  hardBreak: z.strictObject({ type: z.literal('hardBreak') }),
});

const blockKinds: Record<string, z.ZodType> = {
  paragraph: z.strictObject({ type: z.literal('paragraph'), content: z.array(inlineSchema).optional() }),
  heading: z.strictObject({
    type: z.literal('heading'),
    attrs: z.strictObject({ level: z.union([z.literal(2), z.literal(3)]) }),
    content: z.array(inlineSchema).optional(),
  }),
  bulletList: z.strictObject({ type: z.literal('bulletList'), content: z.array(z.lazy(() => listItemSchema)).min(1) }),
  // Tiptap's orderedList always emits `attrs: { start, type }`; `type` is always null here.
  orderedList: z.strictObject({
    type: z.literal('orderedList'),
    attrs: z
      .strictObject({ start: z.number().int().positive().optional(), type: z.null().optional() })
      .optional(),
    content: z.array(z.lazy(() => listItemSchema)).min(1),
  }),
  blockquote: z.strictObject({ type: z.literal('blockquote'), content: z.array(z.lazy(() => blockSchema)).min(1) }),
  image: z.strictObject({
    type: z.literal('image'),
    attrs: z.strictObject({
      asset: ref('asset'),
      alt: z.string(),
      caption: z.string().optional(),
      // This use is decoration: its empty alt text is an answer (decision 116.3). Never projected.
      decorative: z.literal(true).optional(),
    }),
  }),
};
const blockSchema = nodeOf<RichTextBlock>(blockKinds);

const listItemSchema: z.ZodType<RichTextListItem> = z.strictObject({ type: z.literal('listItem'), content: z.array(blockSchema).min(1) });

/**
 * Maximum nesting depth of a document: the `doc` node is level 1, each `content` level adds one.
 * Real documents stay below about 10; Zod's recursive parser overflows the stack at a few
 * thousand levels, so deeper documents are rejected up front instead of throwing.
 */
export const RICH_TEXT_MAX_DEPTH = 50;

/** Iterative (no recursion), so it is safe on arbitrarily deep input. */
function exceedsMaxDepth(root: unknown): boolean {
  const stack: Array<[unknown, number]> = [[root, 1]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop()!;
    if (typeof node !== 'object' || node === null) continue;
    if (depth > RICH_TEXT_MAX_DEPTH) return true;
    const content = (node as { content?: unknown }).content;
    if (Array.isArray(content)) for (const child of content) stack.push([child, depth + 1]);
  }
  return false;
}

const ONE_LINE = /^[^\r\n\u2028\u2029]*$/;

const tableSchema = z
  .strictObject({
    type: z.literal('table'),
    attrs: z.strictObject({
      caption: z.string().max(RICH_TEXT_TABLE_MAX_CAPTION).regex(ONE_LINE),
      headingRow: z.boolean(),
      headingColumn: z.boolean(),
    }),
    content: z
      .array(
        z.strictObject({
          type: z.literal('tableRow'),
          content: z
            .array(
              z.strictObject({
                type: z.literal('tableCell'),
                content: z.array(z.strictObject({ type: z.literal('text'), text: z.string().min(1).regex(ONE_LINE), marks: marksSchema.optional() })).optional(),
              }),
            )
            .min(1)
            .max(RICH_TEXT_TABLE_MAX_COLUMNS),
        }),
      )
      .min(1)
      .max(RICH_TEXT_TABLE_MAX_ROWS),
  })
  .refine((t) => t.content.every((row) => row.content.length === t.content[0]!.content.length), 'every row of a table has the same number of cells');

const componentSchema = z.strictObject({
  type: z.literal('component'),
  attrs: z.strictObject({ name: z.string().regex(COMPONENT_NAME), choice: z.string().regex(COMPONENT_CHOICE).optional() }),
});

const docShape = z.strictObject({
  type: z.literal('doc'),
  // Only here: `blockSchema`, which lists and quotes hold, knows neither.
  content: z.array(nodeOf<RichTextTopBlock>({ ...blockKinds, table: tableSchema, component: componentSchema })).min(1),
});

export const richTextDocSchema: z.ZodType<RichTextDoc> = z
  .unknown()
  .refine((v) => !exceedsMaxDepth(v), `nesting deeper than ${RICH_TEXT_MAX_DEPTH} levels`)
  .pipe(docShape) as unknown as z.ZodType<RichTextDoc>;
