import { canonicalMediaUrl, isRootRelativePath } from './safe-url.ts';
import type { RichTextBlock, RichTextComponent, RichTextDoc, RichTextInline, RichTextListItem, RichTextTable, RichTextTopBlock } from './doc-schema.ts';

/** What is known of a document a link points to: its size, and how many pages it has. */
export interface FileFacts {
  bytes?: number | null | undefined;
  pages?: number | null | undefined;
}

export interface RichTextResolver {
  asset(id: string): { url: string; width: number; height: number } | null;
  entryPath(id: string): string | null;
  /**
   * A file a link points to (a PDF of the library): its delivery URL, or null when it is unknown or
   * not a document, and what is known of the file. Absent: every file link is unresolved, and its mark
   * removed.
   */
  file?(id: string): ({ url: string } & FileFacts) | null;
  /**
   * The local stack's own loopback http origin, given only when the media are served by a local
   * stack (enhancement A4): asset URLs on exactly that origin are then kept too. Absent or null:
   * `https:` only.
   */
  localMediaOrigin?: string | null;
}

export type ProjectedMark =
  | { type: 'bold' }
  | { type: 'italic' }
  | { type: 'code' }
  /** `file`: a link to a document of the library, with its size and page count, each null when it isn't known. */
  | { type: 'link'; attrs: { href: string; file?: { bytes: number | null; pages: number | null } } };

export type ProjectedInline =
  | { type: 'text'; text: string; marks?: ProjectedMark[] }
  | { type: 'hardBreak' };

export type ProjectedBlock =
  | { type: 'paragraph'; content?: ProjectedInline[] }
  | { type: 'heading'; attrs: { level: 2 | 3 }; content?: ProjectedInline[] }
  | { type: 'bulletList'; content: ProjectedListItem[] }
  | { type: 'orderedList'; attrs?: { start: number }; content: ProjectedListItem[] }
  | { type: 'blockquote'; content: ProjectedBlock[] }
  | {
      type: 'image';
      attrs: { src: string; width: number; height: number; alt: string; caption?: string | undefined };
    };

export interface ProjectedListItem {
  type: 'listItem';
  content: ProjectedBlock[];
}

/** A table, as it is stored, with the links in its cells resolved (decision 122.4). */
export interface ProjectedTable {
  type: 'table';
  attrs: RichTextTable['attrs'];
  content: { type: 'tableRow'; content: { type: 'tableCell'; content?: Extract<ProjectedInline, { type: 'text' }>[] }[] }[];
}

/** A component of the site's own, as it is stored. */
export type ProjectedComponent = RichTextComponent;

export type ProjectedTopBlock = ProjectedBlock | ProjectedTable | ProjectedComponent;

export interface ProjectedRichTextDoc {
  type: 'doc';
  content: ProjectedTopBlock[];
}

const wholeAbove0 = (n: unknown): number | null => (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null);

/** Nothing at all when neither is known, so that such a link is projected as it was before there were facts. */
function factsOf(f: FileFacts): { file?: { bytes: number | null; pages: number | null } } {
  const file = { bytes: wholeAbove0(f.bytes), pages: wholeAbove0(f.pages) };
  return file.bytes === null && file.pages === null ? {} : { file };
}

const projectInline = (n: RichTextInline, r: RichTextResolver): ProjectedInline => (n.type === 'hardBreak' ? n : projectText(n, r));

function projectText(n: Extract<RichTextInline, { type: 'text' }>, r: RichTextResolver): Extract<ProjectedInline, { type: 'text' }> {
  if (!n.marks) return { type: 'text', text: n.text };
  const marks: ProjectedMark[] = [];
  for (const m of n.marks) {
    if (m.type !== 'link') {
      marks.push(m);
    } else if (m.attrs.href !== undefined) {
      marks.push({ type: 'link', attrs: { href: m.attrs.href } });
    } else if (m.attrs.asset !== undefined) {
      // Checked as an image's URL is: https, or http on exactly the local stack's origin.
      const file = r.file?.(m.attrs.asset._ref) ?? null;
      const url = file === null ? null : canonicalMediaUrl(file.url, r.localMediaOrigin ?? null);
      if (url !== null) marks.push({ type: 'link', attrs: { href: url, ...factsOf(file!) } });
    } else {
      const path = r.entryPath(m.attrs.entry._ref);
      if (path !== null && isRootRelativePath(path)) marks.push({ type: 'link', attrs: { href: path } });
    }
  }
  return marks.length > 0 ? { type: 'text', text: n.text, marks } : { type: 'text', text: n.text };
}

function projectBlock(b: RichTextBlock, r: RichTextResolver): ProjectedBlock | null {
  switch (b.type) {
    case 'paragraph':
      return b.content ? { type: 'paragraph', content: b.content.map((n) => projectInline(n, r)) } : { type: 'paragraph' };
    case 'heading':
      return b.content
        ? { type: 'heading', attrs: b.attrs, content: b.content.map((n) => projectInline(n, r)) }
        : { type: 'heading', attrs: b.attrs };
    case 'bulletList': {
      const content = projectItems(b.content, r);
      return content.length > 0 ? { type: 'bulletList', content } : null;
    }
    case 'orderedList': {
      // `start` is kept whenever present (even 1); `type` is always null and is dropped.
      const content = projectItems(b.content, r);
      if (content.length === 0) return null;
      return b.attrs?.start !== undefined
        ? { type: 'orderedList', attrs: { start: b.attrs.start }, content }
        : { type: 'orderedList', content };
    }
    case 'blockquote': {
      const content = projectBlocks(b.content, r);
      return content.length > 0 ? { type: 'blockquote', content } : null;
    }
    case 'image': {
      const asset = r.asset(b.attrs.asset._ref);
      const src = asset === null ? null : canonicalMediaUrl(asset.url, r.localMediaOrigin ?? null);
      if (asset === null || src === null) return null;
      return {
        type: 'image',
        attrs: { src, width: asset.width, height: asset.height, alt: b.attrs.alt, caption: b.attrs.caption },
      };
    }
  }
}

function projectTopBlock(b: RichTextTopBlock, r: RichTextResolver): ProjectedTopBlock | null {
  if (b.type === 'component') return b;
  if (b.type !== 'table') return projectBlock(b, r);
  return {
    type: 'table',
    attrs: b.attrs,
    content: b.content.map((row) => ({
      type: 'tableRow',
      content: row.content.map((cell) => (cell.content ? { type: 'tableCell', content: cell.content.map((n) => projectText(n, r)) } : { type: 'tableCell' })),
    })),
  };
}

const projectBlocks = (bs: RichTextBlock[], r: RichTextResolver): ProjectedBlock[] =>
  bs.flatMap((b) => projectBlock(b, r) ?? []);

const projectItems = (items: RichTextListItem[], r: RichTextResolver): ProjectedListItem[] =>
  items.flatMap((i) => {
    const content = projectBlocks(i.content, r);
    return content.length > 0 ? [{ type: 'listItem' as const, content }] : [];
  });

/**
 * Resolves references: images get their delivery URL and size; entry links become path links;
 * file links become links to the file's delivery URL, in a table's cells as anywhere else. A table and
 * a component are delivered as they are stored.
 *
 * Resolver output is checked, not trusted: an entry path must be root-relative (`/x`, not `//x`
 * or `/\x`) and an asset URL must be `https:`, or `http:` on exactly the resolver's
 * `localMediaOrigin` (a local stack, `canonicalMediaUrl`). Anything else counts as unresolved: the
 * image is dropped, the link mark is removed.
 *
 * Pruning rule: a container left with no content after that (a list item, a list, a blockquote,
 * including ones emptied by a dropped child) is removed too, so the output never holds an empty
 * `listItem`, list or `blockquote`. Paragraphs and headings may stay empty, as in the source. A
 * document that loses all its blocks projects to `{ type: 'doc', content: [] }`.
 */
export function projectRichText(doc: RichTextDoc, r: RichTextResolver): ProjectedRichTextDoc {
  return { type: 'doc', content: doc.content.flatMap((b) => projectTopBlock(b, r) ?? []) };
}
