import { COMPONENT_CHOICE, COMPONENT_NAME, fileLinkRefs, optionalNodes, projectRichText, richTextDocSchema, type ProjectedRichTextDoc, type RichTextDoc } from '@litljomi/rich-text';
import { definedOnly, displayOf, draftOf, publishOf, type FieldDisplayOptions, type FieldKind, type RichTextComponentOption } from '../field-kind.ts';
import { resolveAsset, resolveEntry, resolveFile } from '../projection.ts';

export interface RichTextOptions extends FieldDisplayOptions {
  label: string;
  required?: boolean;
  /**
   * The editor can insert images from the media library into the text (off by default). It governs
   * the editor's control only: the format allows image nodes in every rich-text field (§5.4), so
   * images already in a document are kept either way, and the schema snapshot does not record it.
   */
  images?: boolean;
  /**
   * The text may link to PDF documents of the media library (off by default; LB-32). Unlike
   * `images`, it is enforced: a field without it refuses a file link on publish, and a module whose
   * fields never have it can't upload a PDF (`supportsDocuments`). Not in the schema snapshot.
   */
  documents?: boolean;
  /**
   * Inline code: literal text inside a line (decision 122.4). This and the two below are off by
   * default, enforced on publish and in the schema snapshot: **turn one on only when the tenant's site
   * carries `@litljomi/rich-text` 0.2.9 or later.** An older renderer drops words in code without a sign.
   */
  code?: boolean;
  /** Standard tables: a caption, which publishing requires, a heading row and column or not, one line of text in a cell. */
  tables?: boolean;
  /** „Innskot“: the components the site draws, which the editor may put into this text by name. */
  components?: readonly RichTextComponentOption[];
}

/** A rich-text field; each option is present only when it is on. */
export type RichTextField = FieldKind<RichTextDoc, ProjectedRichTextDoc> & { images?: true; documents?: true; code?: true; tables?: true; components?: readonly RichTextComponentOption[] };

const FILE_LINKS_MESSAGE = 'this text may not link to files (the field has no documents option)';
const CODE_MESSAGE = 'this text may not hold inline code (the field has no code option)';
const TABLE_MESSAGE = 'this text may not hold a table (the field has no tables option)';
const COMPONENT_MESSAGE = 'this text may not hold a component (the field has no components option)';

const blank = (s: unknown): boolean => typeof s !== 'string' || s.trim() === '';

/** A frozen copy of the declaration; throws on one that is empty, malformed or repeats itself. */
function checkedComponents(components: readonly RichTextComponentOption[]): readonly RichTextComponentOption[] {
  if (!Array.isArray(components) || components.length === 0) throw new Error('richText: components must be a list of at least one component');
  const names = new Set<string>();
  return Object.freeze(
    (components as readonly RichTextComponentOption[]).map(({ name, label, choices, ...rest }) => {
      if (typeof name !== 'string' || !COMPONENT_NAME.test(name)) throw new Error(`richText: invalid component name ${JSON.stringify(name)} (lower-case letters, digits and "-", starting with a letter, at most 64)`);
      if (names.has(name)) throw new Error(`richText: component "${name}" is declared twice`);
      names.add(name);
      if (blank(label)) throw new Error(`richText: component "${name}" has no label`);
      const unknown = Object.keys(rest)[0];
      if (unknown !== undefined) throw new Error(`richText: component "${name}" has an unknown option "${unknown}"`);
      if (choices === undefined) return Object.freeze({ name, label });
      if (!Array.isArray(choices) || choices.length === 0) throw new Error(`richText: component "${name}" has an empty list of choices`);
      const values = new Set<string>();
      const copy = (choices as readonly { value: string; label: string }[]).map((c) => {
        if (typeof c?.value !== 'string' || !COMPONENT_CHOICE.test(c.value)) throw new Error(`richText: component "${name}" has an invalid choice ${JSON.stringify(c?.value)} (lower-case letters, digits and "-", at most 64)`);
        if (values.has(c.value)) throw new Error(`richText: component "${name}" has the choice "${c.value}" twice`);
        values.add(c.value);
        if (blank(c.label)) throw new Error(`richText: choice "${c.value}" of component "${name}" has no label`);
        return Object.freeze({ value: c.value, label: c.label });
      });
      return Object.freeze({ name, label, choices: Object.freeze(copy) });
    }),
  );
}

export function richText(o: RichTextOptions): RichTextField {
  const required = o.required ?? false;
  const components = o.components === undefined ? undefined : checkedComponents(o.components);
  const published = richTextDocSchema.superRefine((doc, ctx) => {
    const refuse = (message: string, path: (string | number)[] = []) => ctx.addIssue({ code: 'custom', message, path });
    if (o.documents !== true && fileLinkRefs(doc).length > 0) refuse(FILE_LINKS_MESSAGE);
    const holds = optionalNodes(doc);
    if (o.code !== true && holds.code) refuse(CODE_MESSAGE);
    if (o.tables !== true && holds.tables) refuse(TABLE_MESSAGE);
    if (components === undefined && holds.components) refuse(COMPONENT_MESSAGE);
    doc.content.forEach((block, i) => {
      if (block.type === 'table' && o.tables === true && blank(block.attrs.caption)) refuse('a table needs a caption', ['content', i, 'attrs', 'caption']);
      if (block.type !== 'component' || components === undefined) return;
      const { name, choice } = block.attrs;
      const declared = components.find((c) => c.name === name);
      if (declared === undefined) refuse(`the field has no component "${name}"`, ['content', i, 'attrs', 'name']);
      else if (declared.choices === undefined ? choice !== undefined : !declared.choices.some((c) => c.value === choice)) {
        refuse(choice === undefined ? `component "${name}" needs a choice` : `component "${name}" has no choice "${choice}"`, ['content', i, 'attrs', 'choice']);
      }
    });
  });
  return {
    kind: 'richText',
    label: o.label,
    required,
    ...displayOf('richText', o),
    // Only when on, so a field without the option is exactly what it was before the option existed.
    ...(o.images === true ? { images: true as const } : {}),
    ...(o.documents === true ? { documents: true as const } : {}),
    ...(o.code === true ? { code: true as const } : {}),
    ...(o.tables === true ? { tables: true as const } : {}),
    ...(components ? { components } : {}),
    draftSchema: () => draftOf(richTextDocSchema),
    publishSchema: () => publishOf(published, required),
    project: (v, ctx) =>
      v == null
        ? null
        : projectRichText(v, {
            asset: (id) => resolveAsset(ctx, id),
            entryPath: (id) => resolveEntry(ctx, id)?.path ?? null,
            file: (id) => (o.documents === true ? resolveFile(ctx, id) : null),
            localMediaOrigin: ctx.localMediaOrigin ?? null,
          }),
    tsType: () => 'ProjectedRichTextDoc | null',
    withOptions: (x) => richText({ ...o, ...definedOnly(x) }),
  };
}
