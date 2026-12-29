import { z } from 'zod';
import { canonicalHref } from './safe-url.ts';

// v1 rich-text document (spec §5.4). References inside JSON are `{ _ref, _kind }` (§4.3).
// The shapes are strict: an unknown node, mark or attribute is rejected, never stripped.

export type RichTextMark =
  | { type: 'bold' }
  | { type: 'italic' }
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

export interface RichTextDoc {
  type: 'doc';
  content: RichTextBlock[];
}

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

const inlineSchema = z.union([
  z.strictObject({ type: z.literal('text'), text: z.string().min(1), marks: z.array(markSchema).optional() }),
  z.strictObject({ type: z.literal('hardBreak') }),
]);

const blockSchema: z.ZodType<RichTextBlock> = z.lazy(() =>
  z.union([
    z.strictObject({ type: z.literal('paragraph'), content: z.array(inlineSchema).optional() }),
    z.strictObject({
      type: z.literal('heading'),
      attrs: z.strictObject({ level: z.union([z.literal(2), z.literal(3)]) }),
      content: z.array(inlineSchema).optional(),
    }),
    z.strictObject({ type: z.literal('bulletList'), content: z.array(listItemSchema).min(1) }),
    // Tiptap's orderedList always emits `attrs: { start, type }`; `type` is always null here.
    z.strictObject({
      type: z.literal('orderedList'),
      attrs: z
        .strictObject({ start: z.number().int().positive().optional(), type: z.null().optional() })
        .optional(),
      content: z.array(listItemSchema).min(1),
    }),
    z.strictObject({ type: z.literal('blockquote'), content: z.array(blockSchema).min(1) }),
    z.strictObject({
      type: z.literal('image'),
      attrs: z.strictObject({
        asset: ref('asset'),
        alt: z.string(),
        caption: z.string().optional(),
        // This use is decoration: its empty alt text is an answer (decision 116.3). Never projected.
        decorative: z.literal(true).optional(),
      }),
    }),
  ]),
) as z.ZodType<RichTextBlock>;

const listItemSchema: z.ZodType<RichTextListItem> = z.lazy(() =>
  z.strictObject({ type: z.literal('listItem'), content: z.array(blockSchema).min(1) }),
) as z.ZodType<RichTextListItem>;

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

const docShape = z.strictObject({
  type: z.literal('doc'),
  content: z.array(blockSchema).min(1),
});

export const richTextDocSchema: z.ZodType<RichTextDoc> = z
  .unknown()
  .refine((v) => !exceedsMaxDepth(v), `nesting deeper than ${RICH_TEXT_MAX_DEPTH} levels`)
  .pipe(docShape) as unknown as z.ZodType<RichTextDoc>;
