// WR-17 in a text: every standalone „XX“ is marked where it stands, while it is written. A ProseMirror
// decoration added here, in the CMS: the document, its schema and `packages/rich-text` are untouched,
// and nothing of it is saved. No I/O and no component.
//
// The marks follow the same reading as the check that asks before publishing (`publish/checks.ts`):
// a node's inline content is one text, whatever its marks, and anything else inline is a line break.
// So what is marked here is what the question will be about.
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Extension, type Extensions } from '@tiptap/react';
import { PLACEHOLDER, placeholdersIn } from '../publish/checks';

/** The class of a marked „XX“ in the text, and of an image whose alt text or caption holds one. */
export const PLACEHOLDER_CLASS = 'rt-xx';
export const PLACEHOLDER_IMAGE_CLASS = 'rt-xx-img';

const holds = (value: unknown): boolean => typeof value === 'string' && placeholdersIn(value).length > 0;

/** Where the document's placeholders are: each „XX“ in its text, and each image that holds one in its alt text or caption, or table in its caption. */
export function placeholderRanges(doc: ProseMirrorNode): { inline: { from: number; to: number }[]; images: { from: number; to: number }[] } {
  const inline: { from: number; to: number }[] = [];
  const images: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if ((node.type.name === 'image' && (holds(node.attrs.alt) || holds(node.attrs.caption))) || (node.type.name === 'table' && holds(node.attrs.caption))) images.push({ from: pos, to: pos + node.nodeSize });
    if (!node.inlineContent) return;
    // One character for each position inside the node: a text node's own, a line break for any other.
    let text = '';
    node.forEach((child) => {
      text += child.isText ? (child.text ?? '') : '\n'.repeat(child.nodeSize);
    });
    for (const at of placeholdersIn(text)) inline.push({ from: pos + 1 + at, to: pos + 1 + at + PLACEHOLDER.length });
  });
  return { inline, images };
}

const decorationsOf = (doc: ProseMirrorNode): DecorationSet => {
  const { inline, images } = placeholderRanges(doc);
  return DecorationSet.create(doc, [
    ...inline.map(({ from, to }) => Decoration.inline(from, to, { class: PLACEHOLDER_CLASS })),
    ...images.map(({ from, to }) => Decoration.node(from, to, { class: PLACEHOLDER_IMAGE_CLASS })),
  ]);
};

const key = new PluginKey<DecorationSet>('placeholderMarks');

/**
 * The extensions with the placeholder's marks. The plugin only draws: it appends no transaction and
 * changes no document, so it never makes an edit of what was none (RichTextField's `onUpdate`).
 */
export function withPlaceholderMarks(extensions: Extensions): Extensions {
  return [
    ...extensions,
    Extension.create({
      name: 'placeholderMarks',
      addProseMirrorPlugins() {
        return [
          new Plugin<DecorationSet>({
            key,
            state: {
              init: (_config, state) => decorationsOf(state.doc),
              apply: (tr, marks) => (tr.docChanged ? decorationsOf(tr.doc) : marks),
            },
            props: {
              decorations: (state) => key.getState(state),
            },
          }),
        ];
      },
    }),
  ];
}
