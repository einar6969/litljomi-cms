import { fileLinkRefs, projectRichText, richTextDocSchema, type ProjectedRichTextDoc, type RichTextDoc } from '@litljomi/rich-text';
import { definedOnly, displayOf, draftOf, publishOf, type FieldDisplayOptions, type FieldKind } from '../field-kind.ts';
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
}

/** A rich-text field; `images` and `documents` are present, and true, only when the option is on. */
export type RichTextField = FieldKind<RichTextDoc, ProjectedRichTextDoc> & { images?: true; documents?: true };

const FILE_LINKS_MESSAGE = 'this text may not link to files (the field has no documents option)';
const noFileLinks = richTextDocSchema.refine((doc) => fileLinkRefs(doc).length === 0, { message: FILE_LINKS_MESSAGE });

export function richText(o: RichTextOptions): RichTextField {
  const required = o.required ?? false;
  return {
    kind: 'richText',
    label: o.label,
    required,
    ...displayOf('richText', o),
    // Only when on, so a field without the option is exactly what it was before the option existed.
    ...(o.images === true ? { images: true as const } : {}),
    ...(o.documents === true ? { documents: true as const } : {}),
    draftSchema: () => draftOf(richTextDocSchema),
    publishSchema: () => publishOf(o.documents === true ? richTextDocSchema : noFileLinks, required),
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
