export {
  COMPONENT_CHOICE,
  COMPONENT_NAME,
  RICH_TEXT_MAX_DEPTH,
  RICH_TEXT_TABLE_MAX_CAPTION,
  RICH_TEXT_TABLE_MAX_COLUMNS,
  RICH_TEXT_TABLE_MAX_ROWS,
  canonicalUuid,
  richTextDocSchema,
} from './doc-schema.ts';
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
  RichTextComponent,
  RichTextDoc,
  RichTextInline,
  RichTextListItem,
  RichTextMark,
  RichTextTable,
  RichTextTableCell,
  RichTextTopBlock,
} from './doc-schema.ts';
export { fileLinkRefs, optionalNodes, toPlainText } from './plain-text.ts';
export { projectRichText } from './project.ts';
export type { FileFacts, ProjectedRichTextDoc, RichTextResolver } from './project.ts';
export { fileFacts, fileSize } from './file-facts.ts';
export { linkAttributes, type LinkAttributes } from './link-attributes.ts';
export { RichText, type RichTextComponents } from './render.tsx';
// The Tiptap configuration is on its own entry point, `@litljomi/rich-text/editor` (decision 23).
