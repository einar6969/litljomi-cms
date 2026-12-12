import type { RichTextBlock, RichTextDoc, RichTextInline } from './doc-schema.ts';

const inline = (nodes: RichTextInline[] | undefined): string =>
  (nodes ?? []).map((n) => (n.type === 'text' ? n.text : '\n')).join('');

function block(b: RichTextBlock): string {
  switch (b.type) {
    case 'paragraph':
    case 'heading':
      return inline(b.content);
    case 'bulletList':
    case 'orderedList':
      return b.content.map((item) => blocks(item.content, '\n')).join('\n');
    case 'blockquote':
      return blocks(b.content, '\n\n');
    case 'image':
      return '';
  }
}

function blocks(bs: RichTextBlock[], sep: string): string {
  return bs.map(block).filter((s) => s !== '').join(sep);
}

/** Text of the document with blocks separated by a blank line; images contribute nothing. */
export function toPlainText(doc: RichTextDoc): string {
  return blocks(doc.content, '\n\n');
}

/** The files the document's links point to (`asset` link targets), in document order, repeats included. */
export function fileLinkRefs(doc: RichTextDoc): string[] {
  const out: string[] = [];
  const walk = (bs: RichTextBlock[]): void => {
    for (const b of bs) {
      if (b.type === 'paragraph' || b.type === 'heading') {
        for (const n of b.content ?? []) {
          if (n.type !== 'text') continue;
          for (const m of n.marks ?? []) if (m.type === 'link' && m.attrs.asset !== undefined) out.push(m.attrs.asset._ref);
        }
      } else if (b.type === 'bulletList' || b.type === 'orderedList') {
        for (const item of b.content) walk(item.content);
      } else if (b.type === 'blockquote') {
        walk(b.content);
      }
    }
  };
  walk(doc.content);
  return out;
}
