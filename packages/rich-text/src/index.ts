export { RICH_TEXT_MAX_DEPTH, canonicalUuid, richTextDocSchema } from './doc-schema.ts';
export {
  canonicalHref,
  canonicalHttpsUrl,
  canonicalMediaUrl,
  canonicalRootPath,
  isHttpsUrl,
  isRootRelativePath,
  isSafeHref,
  loopbackHttpOrigin,
} from './safe-url.ts';
export type {
  RichTextBlock,
  RichTextDoc,
  RichTextInline,
  RichTextListItem,
  RichTextMark,
} from './doc-schema.ts';
export { fileLinkRefs, toPlainText } from './plain-text.ts';
export { projectRichText } from './project.ts';
export type { FileFacts, ProjectedRichTextDoc, RichTextResolver } from './project.ts';
export { fileFacts, fileSize } from './file-facts.ts';
export { linkAttributes, type LinkAttributes } from './link-attributes.ts';
export { RichText } from './render.tsx';
// The Tiptap configuration is on its own entry point, `@litljomi/rich-text/editor` (decision 23).
