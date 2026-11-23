import { projectRichText, richTextDocSchema, type ProjectedRichTextDoc, type RichTextDoc } from '@litljomi/rich-text';
import { definedOnly, draftOf, publishOf, type FieldKind } from '../field-kind.ts';
import { resolveAsset, resolveEntry } from '../projection.ts';

export interface RichTextOptions {
  label: string;
  required?: boolean;
  /**
   * The editor can insert images from the media library into the text (off by default). It governs
   * the editor's control only: the format allows image nodes in every rich-text field (§5.4), so
   * images already in a document are kept either way, and the schema snapshot does not record it.
   */
  images?: boolean;
}

/** A rich-text field; `images` is present, and true, only when the option is on. */
export type RichTextField = FieldKind<RichTextDoc, ProjectedRichTextDoc> & { images?: true };

export function richText(o: RichTextOptions): RichTextField {
  const required = o.required ?? false;
  return {
    kind: 'richText',
    label: o.label,
    required,
    // Only when on, so a field without the option is exactly what it was before the option existed.
    ...(o.images === true ? { images: true as const } : {}),
    draftSchema: () => draftOf(richTextDocSchema),
    publishSchema: () => publishOf(richTextDocSchema, required),
    project: (v, ctx) =>
      v == null
        ? null
        : projectRichText(v, {
            asset: (id) => resolveAsset(ctx, id),
            entryPath: (id) => resolveEntry(ctx, id)?.path ?? null,
            localMediaOrigin: ctx.localMediaOrigin ?? null,
          }),
    tsType: () => 'ProjectedRichTextDoc | null',
    withOptions: (x) => richText({ ...o, ...definedOnly(x) }),
  };
}
