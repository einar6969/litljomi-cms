// Images inside a rich-text field whose `images` option is on (LABAK stage 3, E5 option a): the
// document changes the toolbar's image control makes, with no I/O. An image node is the v1 format's
// (§5.4, `packages/rich-text`): `asset` (a `{ _ref, _kind: 'asset' }` reference), `alt` (this use's
// alt text) and an optional `caption`, this use's too (MD-06): absent when the image has none.
import { NodeSelection, type Selection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import type { PickedFile } from '@/editor/media/picker-selection';
import { focusText } from './rich-text-links';

/** The image node a selection holds: where it is, its file, and this use's alt text and caption ('' for none). */
export type SelectedImage = { pos: number; ref: string; alt: string; caption: string; decorative?: true };

type AssetRef = { _ref: string; _kind: 'asset' };

const assetOf = (file: PickedFile): AssetRef => ({ _ref: file.id, _kind: 'asset' });

/** The image the selection is on (a node selection of an image node), or null. */
export function selectedImage(editor: Editor): SelectedImage | null {
  return imageOfSelection(editor.state.selection);
}

type NodeLike = { type: { name: string }; attrs: Record<string, unknown> };

const imageOf = (node: NodeLike | null | undefined, pos: number): SelectedImage | null => {
  if (!node || node.type.name !== 'image') return null;
  const asset = node.attrs.asset as Partial<AssetRef> | undefined;
  if (typeof asset?._ref !== 'string') return null;
  return { pos, ref: asset._ref, alt: typeof node.attrs.alt === 'string' ? node.attrs.alt : '', caption: typeof node.attrs.caption === 'string' ? node.attrs.caption : '', ...(node.attrs.decorative === true ? { decorative: true as const } : {}) };
};

function imageOfSelection(selection: Selection): SelectedImage | null {
  return selection instanceof NodeSelection ? imageOf(selection.node, selection.from) : null;
}

/** The image node at `pos`, or null. */
export function imageAt(editor: Editor, pos: number): SelectedImage | null {
  return imageOf(editor.state.doc.nodeAt(pos), pos);
}

/** The positions of the document's image nodes, in order. */
const imagePositions = (doc: Editor['state']['doc']): number[] => {
  const out: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'image') out.push(pos);
  });
  return out;
};

/** A caption as the document stores it: absent when it is empty or only spaces. */
const storedCaption = (caption: string | null | undefined): string | undefined => (caption == null || caption.trim() === '' ? undefined : caption);

/**
 * Inserts the chosen file as an image at the cursor, with the alt text the picker gave it (else the
 * file's default) and the file's own caption, where it has one, as this use's to change, and selects
 * it, so its alt text, its caption and the replace and remove controls show. A text selection is
 * replaced by it; when an image is selected, the new one goes after it.
 */
export function insertImage(editor: Editor, file: PickedFile): boolean {
  return editor
    .chain()
    .command(({ tr, state, commands }) => {
      const type = state.schema.nodes.image;
      if (!type) return false;
      const node = type.create({ asset: assetOf(file), alt: file.alt ?? file.defaultAlt ?? '', caption: storedCaption(file.caption) });
      const before = imagePositions(tr.doc);
      if (imageOfSelection(tr.selection)) tr.insert(tr.selection.to, node);
      else tr.replaceSelectionWith(node, false);
      // The new image is the one whose position no earlier image maps to.
      const mapped = new Set(before.map((pos) => tr.mapping.map(pos)));
      const added = imagePositions(tr.doc).find((pos) => !mapped.has(pos));
      return added === undefined ? true : commands.setNodeSelection(added);
    })
    .run();
}

/**
 * Changes the image at `pos` to another file, with the alt text and the caption given for this use
 * (`altOnReplace`, `captionOnReplace`); an empty caption is none.
 */
export function replaceImage(editor: Editor, pos: number, file: PickedFile, alt: string, caption: string): boolean {
  return editor
    .chain()
    .command(({ tr, commands }) => {
      const node = tr.doc.nodeAt(pos);
      if (!node || node.type.name !== 'image') return false;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, asset: assetOf(file), alt, caption: storedCaption(caption), decorative: undefined });
      return commands.setNodeSelection(pos);
    })
    .run();
}

/** Sets this use's alt text of the image at `pos`; the image stays selected. */
export function setImageAlt(editor: Editor, pos: number, alt: string): boolean {
  return editor
    .chain()
    .command(({ tr }) => {
      const node = tr.doc.nodeAt(pos);
      if (!node || node.type.name !== 'image') return false;
      // An image with a text is not decoration.
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, alt, ...(alt.trim() === '' ? {} : { decorative: undefined }) });
      return true;
    })
    .run();
}

/** Sets this use's caption of the image at `pos`, or takes it away (empty, or only spaces); the image stays selected. */
export function setImageCaption(editor: Editor, pos: number, caption: string): boolean {
  return editor
    .chain()
    .command(({ tr }) => {
      const node = tr.doc.nodeAt(pos);
      if (!node || node.type.name !== 'image') return false;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, caption: storedCaption(caption) });
      return true;
    })
    .run();
}

/** Removes the image at `pos`, and gives the text the focus where it was. */
export function removeImage(editor: Editor, pos: number): boolean {
  const removed = editor
    .chain()
    .command(({ tr }) => {
      const node = tr.doc.nodeAt(pos);
      if (!node || node.type.name !== 'image') return false;
      tr.delete(pos, pos + node.nodeSize);
      return true;
    })
    .run();
  // The focus after the change, so that the selection it left is the one kept (Safari: `focusText`).
  if (removed) focusText(editor);
  return removed;
}

/**
 * This use's alt text once its image is replaced by `file`. An alt text the editor wrote for this
 * use is kept; one they left as it came (the previous file's default alt text, or empty) becomes the
 * new file's default. When the previous file's default is not known (its preview failed), a
 * non-empty alt text is kept, as an image field keeps it.
 */
export function altOnReplace(currentAlt: string, previousDefault: string | null | undefined, file: PickedFile): string {
  const untouched = currentAlt.trim() === '' || (previousDefault !== undefined && currentAlt === (previousDefault ?? ''));
  return untouched ? (file.defaultAlt ?? '') : currentAlt;
}

/**
 * This use's caption once its image is replaced by `file`, by the alt text's rule (`altOnReplace`). A
 * caption the editor wrote for this use is kept; one they left as it came (the previous file's own
 * caption, or empty) becomes the new file's, or none where that file has none, so the new picture
 * never stands under a caption that was the old file's. When the previous file's caption is not known
 * (its preview failed), a caption is kept.
 */
export function captionOnReplace(currentCaption: string, previousCaption: string | null | undefined, file: PickedFile): string {
  const untouched = currentCaption.trim() === '' || (previousCaption !== undefined && currentCaption === (previousCaption ?? ''));
  return untouched ? (file.caption ?? '') : currentCaption;
}
