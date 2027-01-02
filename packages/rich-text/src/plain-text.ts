import type { RichTextComponent, RichTextDoc, RichTextInline, RichTextTopBlock } from './doc-schema.ts';

/** What stands for a component in the text. A site's text has nothing for it; the editor's comparisons name it. */
type ComponentText = (attrs: RichTextComponent['attrs']) => string;

const inline = (nodes: RichTextInline[] | undefined): string =>
  (nodes ?? []).map((n) => (n.type === 'text' ? n.text : '\n')).join('');

function block(b: RichTextTopBlock, component: ComponentText): string {
  switch (b.type) {
    case 'paragraph':
    case 'heading':
      return inline(b.content);
    case 'bulletList':
    case 'orderedList':
      return b.content.map((item) => blocks(item.content, '\n', component)).join('\n');
    case 'blockquote':
      return blocks(b.content, '\n\n', component);
    case 'image':
      return '';
    case 'table':
      // The caption, then a line for each row; an empty cell keeps its place in a row that says something.
      return [b.attrs.caption, ...b.content.map((row) => row.content.map((cell) => inline(cell.content))).map((cells) => (cells.every((c) => c === '') ? '' : cells.join(' | ')))].filter((line) => line.trim() !== '').join('\n');
    case 'component':
      return component(b.attrs);
  }
}

function blocks(bs: readonly RichTextTopBlock[], sep: string, component: ComponentText): string {
  return bs.map((b) => block(b, component)).filter((s) => s !== '').join(sep);
}

/** Text of the document with blocks separated by a blank line; images contribute nothing, and neither do components unless `component` says what. */
export function toPlainText(doc: RichTextDoc, component: ComponentText = () => ''): string {
  return blocks(doc.content, '\n\n', component);
}

/** Every stretch of text in the document, in its order: in paragraphs, headings, lists, quotes and cells. */
function texts(doc: RichTextDoc): Extract<RichTextInline, { type: 'text' }>[] {
  const out: Extract<RichTextInline, { type: 'text' }>[] = [];
  const line = (nodes: readonly RichTextInline[] | undefined): void => {
    for (const n of nodes ?? []) if (n.type === 'text') out.push(n);
  };
  const walk = (bs: readonly RichTextTopBlock[]): void => {
    for (const b of bs) {
      if (b.type === 'paragraph' || b.type === 'heading') line(b.content);
      else if (b.type === 'bulletList' || b.type === 'orderedList') for (const item of b.content) walk(item.content);
      else if (b.type === 'blockquote') walk(b.content);
      else if (b.type === 'table') for (const row of b.content) for (const cell of row.content) line(cell.content);
    }
  };
  walk(doc.content);
  return out;
}

/** The files the document's links point to (`asset` link targets), in document order, repeats included. */
export function fileLinkRefs(doc: RichTextDoc): string[] {
  return texts(doc).flatMap((n) => (n.marks ?? []).flatMap((m) => (m.type === 'link' && m.attrs.asset !== undefined ? [m.attrs.asset._ref] : [])));
}

/** What the document holds that a field takes only with an option of its own (decision 122.4). */
export function optionalNodes(doc: RichTextDoc): { code: boolean; tables: boolean; components: boolean } {
  return {
    code: texts(doc).some((n) => n.marks?.some((m) => m.type === 'code') === true),
    tables: doc.content.some((b) => b.type === 'table'),
    components: doc.content.some((b) => b.type === 'component'),
  };
}
